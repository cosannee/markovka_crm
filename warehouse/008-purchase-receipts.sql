begin;

do $migration$
declare
 source text := pg_get_functiondef('public.crm_stock_command(uuid,jsonb)'::regprocedure);
 receive_anchor text := substring(source from $anchor$update[[:space:]]+crm_stock\.purchases[[:space:]]+set[[:space:]]+received_at[[:space:]]*=[[:space:]]*now\(\)[[:space:]]+where[[:space:]]+warehouse_id[[:space:]]*=[[:space:]]*w\.id[[:space:]]+and[[:space:]]+material_id[[:space:]]*=[[:space:]]*mid;$anchor$);
 event_anchor text := substring(source from $anchor$select[[:space:]]+w\.id,[[:space:]]*mid,[[:space:]]*uid,[[:space:]]*op,[[:space:]]*old,[[:space:]]*to_jsonb\(p\)[[:space:]]+from[[:space:]]+crm_stock\.purchases[[:space:]]+p$anchor$);
 receive_branch text := $receipt$
    declare
     received_quantity numeric := (p_payload->>'quantity')::numeric;
     total_quantity numeric := (p_payload->>'total_quantity')::numeric;
     updated_at timestamptz;
    begin
     select * into m from crm_stock.materials where id=mid;
     select * into a from crm_stock.assignments where warehouse_id=w.id and material_id=mid;
     select * into b from crm_stock.balances where warehouse_id=w.id and material_id=mid;
     if received_quantity is null then raise exception 'Введите поступившее количество в разделе «Поставки»'; end if;
     if coalesce(b.version,0) is distinct from (p_payload->>'version')::integer or
        a.version is distinct from (p_payload->>'assignment_version')::integer or
        m.version is distinct from (p_payload->>'material_version')::integer then
      raise exception 'Остаток или настройки материала изменились. Обновите склад и повторите';
     end if;
     if received_quantity::text in ('NaN','Infinity','-Infinity') or received_quantity<=0 or
        received_quantity>99999999999 or received_quantity<>round(received_quantity,3) or
        (m.unit in ('шт.','упаковка') and received_quantity<>trunc(received_quantity)) then
      raise exception 'Проверьте количество, которое пришло';
     end if;
     if b.quantity is not null then total_quantity:=b.quantity+received_quantity; end if;
     if total_quantity is null or total_quantity::text in ('NaN','Infinity','-Infinity') or
        total_quantity<received_quantity or total_quantity>99999999999 or total_quantity<>round(total_quantity,3) or
        (m.unit in ('шт.','упаковка') and total_quantity<>trunc(total_quantity)) then
      raise exception 'Укажите точный остаток после приёмки, не меньше поступившего количества';
     end if;

     updated_at:=clock_timestamp();
     old:=old||jsonb_build_object('balance',to_jsonb(b));
     insert into crm_stock.balances(warehouse_id,material_id,quantity,stock_level,checked_at)
     values(w.id,mid,total_quantity,null,updated_at)
     on conflict(warehouse_id,material_id) do update set
      quantity=excluded.quantity,stock_level=null,checked_at=excluded.checked_at,version=crm_stock.balances.version+1;
     update crm_stock.purchases set received_at=updated_at where warehouse_id=w.id and material_id=mid;
    end;
$receipt$;
 event_branch text := $event$
   select w.id,mid,uid,op,old,to_jsonb(p)||case when op='purchase_received' then jsonb_build_object(
    'received_quantity',(p_payload->>'quantity')::numeric,'unit',m.unit,
    'quantity',(select bb.quantity from crm_stock.balances bb where bb.warehouse_id=w.id and bb.material_id=mid))
    else '{}'::jsonb end from crm_stock.purchases p$event$;
begin
 if strpos(source,'received_quantity numeric := (p_payload')=0 then
  if receive_anchor is null or event_anchor is null then
   raise exception 'Текущая версия приёмки склада отличается от ожидаемой';
  end if;
  execute replace(replace(source,receive_anchor,receive_branch),event_anchor,event_branch);
 end if;
end
$migration$;

commit;

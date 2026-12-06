begin;

do $migration$
declare
 command_source text := pg_get_functiondef('public.crm_stock_command(uuid,jsonb)'::regprocedure);
 read_source text := pg_get_functiondef('public.crm_stock_read(bigint)'::regprocedure);
 command_anchor constant text := '  if op in (''purchase_ordered'',''purchase_received'') then';
 read_anchor constant text := '''plush_stock_level_supported'',true,';
 arrival_branch constant text := $arrival$
  if op='stock_arrival' then
   if jsonb_typeof(p_payload->'items') is distinct from 'array' or jsonb_array_length(p_payload->'items')=0 then
    raise exception 'Выберите поступившие материалы';
   end if;
   if jsonb_array_length(p_payload->'items')<>(select count(distinct value->>'material_id') from jsonb_array_elements(p_payload->'items')) then
    raise exception 'Каждый материал можно указать один раз';
   end if;
   for item in select value from jsonb_array_elements(p_payload->'items') loop
    declare
     received numeric := (item->>'received_quantity')::numeric;
     grade text := item->>'stock_level';
     purchase_date timestamptz := (item->>'ordered_at')::timestamptz;
     changed_at timestamptz := clock_timestamp();
     scale text;
    begin
     mid:=(item->>'material_id')::uuid;
     select * into m from crm_stock.materials where id=mid;
     select * into a from crm_stock.assignments where warehouse_id=w.id and material_id=mid;
     select * into b from crm_stock.balances where warehouse_id=w.id and material_id=mid;
     if a.active is distinct from true or m.active is distinct from true then
      raise exception 'Материал больше не назначен. Обновите склад';
     end if;
     if coalesce(b.version,0) is distinct from (item->>'version')::integer or
        a.version is distinct from (item->>'assignment_version')::integer or
        m.version is distinct from (item->>'material_version')::integer then
      raise exception 'Остаток или настройки материала изменились. Обновите склад и повторите';
     end if;
     if received is null or received::text in ('NaN','Infinity','-Infinity') or received<=0 or
        received>99999999999 or received<>round(received,3) or
        (m.unit in ('шт.','упаковка') and received<>trunc(received)) then
      raise exception 'Проверьте поступившее количество для «%»',m.name;
     end if;

     select case
      when m.unit='м' and lower(trim(m.name)) like 'плюш%' then 'plush'
      when m.unit='м' and lower(trim(c.name)) in ('ткани одежда','ткани для одежды','букле') then 'fabric'
      when m.unit='шт.' and lower(trim(c.name))='полиграфия' then 'print'
     end into scale from crm_stock.categories c where c.id=m.category_id;
     qty:=null;
     if scale='plush' or (scale is not null and b.quantity is null) then
      if grade is null or grade not in ('very_low','low','normal','high') or
         (scale='plush' and grade not in ('low','high')) then
       raise exception 'Выберите оценку остатка после поступления для «%»',m.name;
      end if;
     else
      if grade is not null then raise exception 'Для «%» нужен точный остаток',m.name; end if;
      qty:=case when b.quantity is not null then b.quantity+received else (item->>'total_quantity')::numeric end;
      if qty is null or qty::text in ('NaN','Infinity','-Infinity') or qty<received or qty>99999999999 or
         qty<>round(qty,3) or (m.unit in ('шт.','упаковка') and qty<>trunc(qty)) then
       raise exception 'Проверьте итоговый остаток для «%»',m.name;
      end if;
     end if;

     if purchase_date is not null then
      update crm_stock.purchases set received_at=changed_at
      where warehouse_id=w.id and material_id=mid and ordered_at=purchase_date and received_at is null;
      if not found then raise exception 'Статус закупки изменился. Обновите склад'; end if;
     end if;
     insert into crm_stock.balances(warehouse_id,material_id,quantity,stock_level,checked_at)
     values(w.id,mid,qty,grade,changed_at)
     on conflict(warehouse_id,material_id) do update set
      quantity=excluded.quantity,stock_level=excluded.stock_level,checked_at=excluded.checked_at,
      version=crm_stock.balances.version+1;

     insert into crm_stock.events(warehouse_id,material_id,actor_id,action,before_value,after_value,happened_at)
     values(w.id,mid,uid,op,to_jsonb(b),
      jsonb_build_object('quantity',qty,'stock_level',grade,'unit',m.unit,'received_quantity',received,'ordered_at',purchase_date),changed_at);
    end;
   end loop;
  elsif op in ('purchase_ordered','purchase_received') then$arrival$;
begin
 perform pg_advisory_xact_lock(773401,1);
 if strpos(command_source,'if op=''stock_arrival'' then')=0 then
  if strpos(command_source,command_anchor)=0 or strpos(command_source,'received_quantity numeric := (p_payload')=0 then
   raise exception 'Сначала примените обновление приёмки закупок';
  end if;
  execute replace(command_source,command_anchor,arrival_branch);
 end if;
 if strpos(read_source,'''stock_arrivals_supported''')=0 then
  if strpos(read_source,read_anchor)=0 then raise exception 'Сначала примените обновление оценки плюша'; end if;
  execute replace(read_source,read_anchor,read_anchor||'''stock_arrivals_supported'',true,');
 end if;
end
$migration$;

commit;

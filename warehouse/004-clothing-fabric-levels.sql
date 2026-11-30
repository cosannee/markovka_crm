begin;

-- Оценка и точное измерение хранятся раздельно. Старые записи сохраняют метры.
alter table crm_stock.balances alter column quantity drop not null,
  add column if not exists stock_level text
    check (num_nonnulls(quantity, stock_level) = 1 and (stock_level is null or stock_level in ('very_low', 'low', 'normal', 'high')));
alter table crm_stock.session_lines alter column quantity drop not null,
  add column if not exists stock_level text
    check (num_nonnulls(quantity, stock_level) = 1 and (stock_level is null or stock_level in ('very_low', 'low', 'normal', 'high')));

do $migration$
declare
  command_source text := pg_get_functiondef('public.crm_stock_command(uuid,jsonb)'::regprocedure);
  read_source text := pg_get_functiondef('public.crm_stock_read(bigint)'::regprocedure);
  previous_block text := $old$
    qty:=(item->>'quantity')::numeric;
    if qty is null or qty<0 or qty>99999999999 or qty<>round(qty,3) or qty::text in ('NaN','Infinity','-Infinity') or (m.unit in ('шт.','упаковка') and qty<>trunc(qty)) then raise exception 'Проверьте количество'; end if;
    insert into crm_stock.balances(warehouse_id,material_id,quantity,checked_at) values(w.id,mid,qty,now())
    on conflict(warehouse_id,material_id) do update set quantity=excluded.quantity,checked_at=excluded.checked_at,version=crm_stock.balances.version+1;
    if op='inventory' then
     insert into crm_stock.session_lines(session_id,material_id,quantity) values(s.id,mid,qty)
     on conflict(session_id,material_id) do update set quantity=excluded.quantity,checked_at=excluded.checked_at;
    end if;
    insert into crm_stock.events(warehouse_id,material_id,session_id,actor_id,action,before_value,after_value,reason) values(w.id,mid,s.id,uid,op,to_jsonb(b),jsonb_build_object('quantity',qty,'unit',m.unit),nullif(reason,''));
$old$;
  next_block text := $new$
    qty:=(item->>'quantity')::numeric;
    level_value:=item->>'stock_level';
    if level_value is not null then
     if qty is not null or level_value not in ('very_low','low','normal','high') or m.unit <> 'м' or
        not exists(select 1 from crm_stock.categories c where c.id=m.category_id and lower(trim(c.name)) in ('ткани одежда','ткани для одежды')) then
      raise exception 'Проверьте оценку остатка ткани';
     end if;
    elsif qty is null or qty<0 or qty>99999999999 or qty<>round(qty,3) or qty::text in ('NaN','Infinity','-Infinity') or (m.unit in ('шт.','упаковка') and qty<>trunc(qty)) then
     raise exception 'Проверьте количество';
    end if;
    insert into crm_stock.balances(warehouse_id,material_id,quantity,stock_level,checked_at) values(w.id,mid,qty,level_value,now())
    on conflict(warehouse_id,material_id) do update set quantity=excluded.quantity,stock_level=excluded.stock_level,checked_at=excluded.checked_at,version=crm_stock.balances.version+1;
    if op='inventory' then
     insert into crm_stock.session_lines(session_id,material_id,quantity,stock_level) values(s.id,mid,qty,level_value)
     on conflict(session_id,material_id) do update set quantity=excluded.quantity,stock_level=excluded.stock_level,checked_at=excluded.checked_at;
    end if;
    insert into crm_stock.events(warehouse_id,material_id,session_id,actor_id,action,before_value,after_value,reason)
    values(w.id,mid,s.id,uid,op,to_jsonb(b),jsonb_build_object('quantity',qty,'stock_level',level_value,'unit',m.unit),nullif(reason,''));
$new$;
begin
  if strpos(command_source,'level_value:=item->>''stock_level'';') = 0 then
    if strpos(command_source,previous_block) = 0 or strpos(command_source,'qty numeric; minimum_value numeric;') = 0 then
      raise exception 'Текущая версия записи остатков отличается от ожидаемой';
    end if;
    execute replace(replace(command_source,'qty numeric; minimum_value numeric;','qty numeric; level_value text; minimum_value numeric;'),previous_block,next_block);
  end if;
  if strpos(read_source,'''stock_level_supported'',true') = 0 then
    if strpos(read_source,'jsonb_build_object(''admin'',admin,') = 0 then
      raise exception 'Текущая версия чтения остатков отличается от ожидаемой';
    end if;
    execute replace(read_source,'jsonb_build_object(''admin'',admin,','jsonb_build_object(''admin'',admin,''stock_level_supported'',true,');
  end if;
end
$migration$;

commit;

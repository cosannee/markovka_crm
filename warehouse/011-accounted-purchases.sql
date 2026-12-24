begin;

do $migration$
declare
 source text := pg_get_functiondef('public.crm_stock_command(uuid,jsonb)'::regprocedure);
 read_source text := pg_get_functiondef('public.crm_stock_read(bigint)'::regprocedure);
 anchor constant text := '  if op=''stock_arrival'' then';
 read_anchor constant text := '''stock_arrivals_supported'',true,';
 branch constant text := $branch$
  if op='purchase_accounted' then
   if not admin then raise exception 'Нет доступа' using errcode='42501'; end if;
   mid:=(p_payload->>'material_id')::uuid;
   select to_jsonb(p) into old from crm_stock.purchases p
   where p.warehouse_id=w.id and p.material_id=mid for update;
   if old is null or old->>'received_at' is not null or
      (old->>'ordered_at')::timestamptz is distinct from (p_payload->>'ordered_at')::timestamptz then
    raise exception 'Статус поставки изменился. Обновите склад';
   end if;
   update crm_stock.purchases set received_at=clock_timestamp()
   where warehouse_id=w.id and material_id=mid and received_at is null;
   insert into crm_stock.events(warehouse_id,material_id,actor_id,action,before_value,after_value,reason)
   select w.id,mid,uid,op,old,to_jsonb(p),'Поставка уже включена в остаток ранее; повторная приёмка не нужна'
   from crm_stock.purchases p where p.warehouse_id=w.id and p.material_id=mid;
  elsif op='stock_arrival' then$branch$;
begin
 perform pg_advisory_xact_lock(773401,1);
 if strpos(source,'if op=''purchase_accounted'' then')=0 then
  if strpos(source,anchor)=0 then raise exception 'Текущая версия склада отличается от ожидаемой'; end if;
  execute replace(source,anchor,branch);
 end if;
 if strpos(read_source,'''purchase_accounted_supported''')=0 then
  if strpos(read_source,read_anchor)=0 then raise exception 'Текущая версия чтения склада отличается от ожидаемой'; end if;
  execute replace(read_source,read_anchor,read_anchor||'''purchase_accounted_supported'',true,');
 end if;
end
$migration$;

commit;

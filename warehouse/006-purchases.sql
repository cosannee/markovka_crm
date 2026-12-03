begin;
create table if not exists crm_stock.purchases (
 warehouse_id uuid not null,
 material_id uuid not null,
 ordered_at timestamptz not null default now(),
 received_at timestamptz,
 primary key (warehouse_id,material_id),
 foreign key (warehouse_id,material_id) references crm_stock.assignments
);
alter table crm_stock.purchases enable row level security;
revoke all on crm_stock.purchases from public, anon, authenticated;

do $migration$
declare
 command_source text := pg_get_functiondef('public.crm_stock_command(uuid,jsonb)'::regprocedure);
 read_source text := pg_get_functiondef('public.crm_stock_read(bigint)'::regprocedure);
 old_permission text := '(''category'',''material'',''assign'',''settings'',''correct'')';
 new_permission text := '(''category'',''material'',''assign'',''settings'',''correct'',''purchase_ordered'',''purchase_received'')';
 anchor text := '  if op=''settings'' then';
 branch text := $branch$  if op in ('purchase_ordered','purchase_received') then
   mid:=(p_payload->>'material_id')::uuid;
   if not exists(select 1 from crm_stock.assignments a2 join crm_stock.materials m2 on m2.id=a2.material_id
                 where a2.warehouse_id=w.id and a2.material_id=mid and a2.active and m2.active) then
    raise exception 'Материал больше не назначен';
   end if;
   select to_jsonb(p) into old from crm_stock.purchases p where p.warehouse_id=w.id and p.material_id=mid;
   if (old->>'ordered_at')::timestamptz is distinct from (p_payload->>'ordered_at')::timestamptz then
    raise exception 'Статус закупки изменился. Обновите склад';
   end if;
   if op='purchase_ordered' and (old is null or old->>'received_at' is not null) then
    insert into crm_stock.purchases(warehouse_id,material_id) values(w.id,mid)
    on conflict(warehouse_id,material_id) do update set ordered_at=excluded.ordered_at,received_at=null;
   elsif op='purchase_received' and old is not null and old->>'received_at' is null then
    update crm_stock.purchases set received_at=now() where warehouse_id=w.id and material_id=mid;
   else
    raise exception 'Статус закупки уже изменился. Обновите склад';
   end if;
   insert into crm_stock.events(warehouse_id,material_id,actor_id,action,before_value,after_value)
   select w.id,mid,uid,op,old,to_jsonb(p) from crm_stock.purchases p where p.warehouse_id=w.id and p.material_id=mid;
  elsif op='settings' then$branch$;
 read_anchor text := ' ''balances'',';
 read_branch text := $read$ 'purchases',(select coalesce(jsonb_agg(to_jsonb(p)),'[]') from crm_stock.purchases p join crm_stock.warehouses w on w.id=p.warehouse_id where admin or w.owner_id=uid),
 'balances',$read$;
begin
 if strpos(command_source,new_permission)=0 then
  if strpos(command_source,old_permission)=0 or strpos(command_source,anchor)=0 then
   raise exception 'Текущая версия записи склада отличается от ожидаемой';
  end if;
  execute replace(replace(command_source,old_permission,new_permission),anchor,branch);
 end if;
 if strpos(read_source,'''purchases'',')=0 then
  if strpos(read_source,read_anchor)=0 then raise exception 'Текущая версия чтения склада отличается от ожидаемой'; end if;
  execute replace(read_source,read_anchor,read_branch);
 end if;
end
$migration$;
commit;

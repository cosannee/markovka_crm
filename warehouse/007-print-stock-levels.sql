begin;

do $migration$
declare
  command_source text := pg_get_functiondef('public.crm_stock_command(uuid,jsonb)'::regprocedure);
  read_source text := pg_get_functiondef('public.crm_stock_read(bigint)'::regprocedure);
  old_rule text := substring(command_source from $old$m\.unit[[:space:]]*<>[[:space:]]*'м'[[:space:]]+or[[:space:]]+not exists\(select 1 from crm_stock\.categories c where c\.id=m\.category_id and lower\(trim\(c\.name\)\) in \('ткани одежда',[[:space:]]*'ткани для одежды',[[:space:]]*'букле'\)\)$old$);
  boucle_flag text := substring(read_source from $flag$'boucle_stock_level_supported'[[:space:]]*,[[:space:]]*true[[:space:]]*,$flag$);
  new_rule text := $new$not exists(
       select 1 from crm_stock.categories c where c.id=m.category_id and (
        (m.unit='м' and lower(trim(c.name)) in ('ткани одежда','ткани для одежды','букле'))
        or (m.unit='шт.' and lower(trim(c.name))='полиграфия')
       )
     )$new$;
begin
  perform pg_advisory_xact_lock(773401,1);
  if strpos(command_source,new_rule) = 0 then
    if old_rule is null then
      raise exception 'Текущая версия записи остатков отличается от ожидаемой';
    end if;
    execute replace(replace(command_source,old_rule,new_rule),
      'Проверьте оценку остатка ткани','Проверьте оценку остатка');
  end if;
  if strpos(read_source,'''print_stock_level_supported''') = 0 then
    if boucle_flag is null then
      raise exception 'Сначала примените обновление оценки остатков букле';
    end if;
    execute replace(read_source,boucle_flag,boucle_flag||'''print_stock_level_supported'',true,');
  end if;
end
$migration$;

insert into crm_stock.categories(name) values ('Полиграфия')
on conflict do nothing;

insert into crm_stock.materials(category_id,name,unit)
select c.id, items.name, 'шт.'
from (values
  ('упаковка','Бумага газетная'),
  ('упаковка','Бумага тишью белая'),
  ('полиграфия','Наклейки [Марковка]'),
  ('полиграфия','Бирки Девочка'),
  ('полиграфия','Бирки Мальчик'),
  ('полиграфия','Открытки'),
  ('полиграфия','Уход и рекомендации')
) as items(category_name,name)
join crm_stock.categories c on lower(trim(c.name))=items.category_name
on conflict do nothing;

commit;

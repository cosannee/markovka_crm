begin;

do $migration$
declare
 command_source text := pg_get_functiondef('public.crm_stock_command(uuid,jsonb)'::regprocedure);
 read_source text := pg_get_functiondef('public.crm_stock_read(bigint)'::regprocedure);
 plush_rule constant text := $plush$or (m.unit='м' and lower(trim(m.name)) like 'плюш%' and level_value in ('low','high'))$plush$;
 print_rule text := substring(command_source from $rule$or[[:space:]]*\(m\.unit[[:space:]]*=[[:space:]]*'шт\.'[[:space:]]+and[[:space:]]+lower\(trim\(c\.name\)\)[[:space:]]*=[[:space:]]*'полиграфия'\)$rule$);
 print_flag text := substring(read_source from $flag$'print_stock_level_supported'[[:space:]]*,[[:space:]]*true[[:space:]]*,$flag$);
begin
 perform pg_advisory_xact_lock(773401,1);
 if strpos(command_source,plush_rule)=0 then
  if print_rule is null then raise exception 'Текущая версия записи остатков отличается от ожидаемой'; end if;
  execute replace(command_source,print_rule,print_rule||E'\n        '||plush_rule);
 end if;
 if strpos(read_source,'''plush_stock_level_supported''')=0 then
  if print_flag is null then raise exception 'Сначала примените обновление оценки остатков полиграфии'; end if;
  execute replace(read_source,print_flag,print_flag||'''plush_stock_level_supported'',true,');
 end if;
end
$migration$;

commit;

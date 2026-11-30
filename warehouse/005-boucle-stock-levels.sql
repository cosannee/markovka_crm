begin;

do $migration$
declare
  command_source text := pg_get_functiondef('public.crm_stock_command(uuid,jsonb)'::regprocedure);
  read_source text := pg_get_functiondef('public.crm_stock_read(bigint)'::regprocedure);
  old_categories text := '(''ткани одежда'',''ткани для одежды'')';
  new_categories text := '(''ткани одежда'',''ткани для одежды'',''букле'')';
begin
  if strpos(command_source,new_categories) = 0 then
    if strpos(command_source,old_categories) = 0 then
      raise exception 'Сначала примените обновление оценки остатков тканей одежды';
    end if;
    execute replace(command_source,old_categories,new_categories);
  end if;
  if strpos(read_source,'''boucle_stock_level_supported'',true') = 0 then
    if strpos(read_source,'''stock_level_supported'',true,') = 0 then
      raise exception 'Сначала примените обновление оценки остатков тканей одежды';
    end if;
    execute replace(read_source,'''stock_level_supported'',true,','''stock_level_supported'',true,''boucle_stock_level_supported'',true,');
  end if;
end
$migration$;

commit;

begin;
do $migration$
declare
  source text := pg_get_functiondef('public.crm_master_week_responses(date,integer)'::regprocedure);
  anchor constant text := '    if p_quantity not between 0 and 30 then';
  guard constant text := $guard$    if extract(isodow from now() at time zone 'Asia/Vladivostok') > 5 then
      raise exception 'Приём ответов завершился в пятницу в 23:59 по Владивостоку';
    end if;
$guard$;
begin
  if strpos(source,guard)=0 then
    if strpos(source,anchor)=0 then
      raise exception 'Сначала установите сохранение ответов мастеров';
    end if;
    execute replace(source,anchor,guard||anchor);
  end if;
end
$migration$;
commit;

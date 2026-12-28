-- Include the separately selected toy color in the restricted master order view.
-- Does not change existing orders or expose any additional customer details.
begin;

do $migration$
declare
  source text := pg_get_functiondef('crm_private.master_order(jsonb)'::regprocedure);
  anchor constant text := '''toyType'',''weightG''';
begin
  if strpos(source,'''toyColor''')=0 then
    if strpos(source,anchor)=0 then
      raise exception 'Текущая версия карточки мастера отличается от ожидаемой';
    end if;
    execute replace(source,anchor,'''toyType'',''toyColor'',''weightG''');
  end if;
end
$migration$;

commit;

begin;
do $migration$
declare
  response_source text := pg_get_functiondef('public.crm_master_week_responses(date,integer)'::regprocedure);
  order_source text := pg_get_functiondef('public.crm_master_orders(text,integer)'::regprocedure);
  member constant text := $member$(p.role='master' or (p.role='director' and coalesce(nullif(p.master_name,''),p.name)='Даша'))$member$;
  order_anchor constant text := 'crm_private.master_order(o.data)';
  has_waybill constant text := $waybill$||jsonb_build_object('hasWaybill',coalesce(btrim(o.data->>'sdekNum'),'')<>'')$waybill$;
begin
  if strpos(response_source,member)=0 then
    if strpos(response_source,$old$p.role not in ('manager','master')$old$)=0
      or strpos(response_source,$old$p.role <> 'master'$old$)=0
      or strpos(response_source,$old$p.role='master' and r.user_id=p.user_id$old$)=0 then
      raise exception 'Не найдены действующие правила ответов мастеров';
    end if;
    response_source := replace(response_source,$old$p.role not in ('manager','master')$old$,$new$not (p.role='manager' or $new$||member||')');
    response_source := replace(response_source,$old$p.role <> 'master'$old$,'not '||member);
    response_source := replace(response_source,$old$p.role='master' and r.user_id=p.user_id$old$,member||' and r.user_id=p.user_id');
    execute response_source;
  end if;
  if strpos(order_source,has_waybill)=0 then
    if strpos(order_source,order_anchor)=0 then raise exception 'Не найдено представление заказов мастера'; end if;
    execute replace(order_source,order_anchor,order_anchor||has_waybill);
  end if;
end
$migration$;
commit;

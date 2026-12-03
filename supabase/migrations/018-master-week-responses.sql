begin;
create table if not exists crm_private.master_week_responses (
  user_id uuid not null references public.crm_profiles(user_id),
  week_start date not null check (extract(isodow from week_start) = 1),
  quantity integer not null check (quantity between 0 and 30),
  submitted_at timestamptz not null default now(),
  primary key(user_id, week_start)
);
alter table crm_private.master_week_responses enable row level security;
revoke all on crm_private.master_week_responses from public, anon, authenticated;

create or replace function public.crm_master_week_responses(p_week date, p_quantity integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.crm_profiles;
  next_week date := date_trunc('week',now() at time zone 'Asia/Vladivostok')::date + 7;
  result jsonb;
begin
  select * into p from public.crm_profiles where user_id=auth.uid() and active;
  if p.user_id is null or p.role not in ('manager','master') then
    raise exception 'Нет доступа' using errcode='42501';
  end if;
  if p_week is distinct from next_week then
    raise exception 'Наступила новая неделя. Обновите обзор и проверьте даты';
  end if;
  if p_quantity is not null then
    if p.role <> 'master' then raise exception 'Нет доступа' using errcode='42501'; end if;
    if p_quantity not between 0 and 30 then raise exception 'Введите целое число от 0 до 30'; end if;
    insert into crm_private.master_week_responses(user_id,week_start,quantity)
    values(p.user_id,next_week,p_quantity)
    on conflict(user_id,week_start) do update set quantity=excluded.quantity, submitted_at=now()
    where master_week_responses.quantity is distinct from excluded.quantity;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('name',coalesce(nullif(profile.master_name,''),profile.name),
     'week_start',r.week_start,'quantity',r.quantity,'submitted_at',r.submitted_at)
     order by r.week_start desc, r.submitted_at desc, profile.name),'[]'::jsonb) into result
  from crm_private.master_week_responses r join public.crm_profiles profile on profile.user_id=r.user_id
  where (p.role='master' and r.user_id=p.user_id and r.week_start=next_week)
     or (p.role='manager' and r.week_start between next_week-28 and next_week);
  return result;
end
$$;
revoke all on function public.crm_master_week_responses(date,integer) from public, anon;
grant execute on function public.crm_master_week_responses(date,integer) to authenticated;
commit;

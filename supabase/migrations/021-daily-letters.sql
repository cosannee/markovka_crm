begin;
create table if not exists crm_private.letter_recipient (
 user_id uuid primary key references public.crm_profiles(user_id) on delete cascade,
 audience text not null unique check (audience in ('coo','founder'))
);
create table if not exists crm_private.letter_catalog (
 effective_from date primary key,
 version uuid not null default gen_random_uuid(),
 body jsonb not null
);
create table if not exists crm_private.letter_pair_day (
 day date primary key,
 cycle integer,
 message jsonb
);
create table if not exists crm_private.letter_user_day (
 user_id uuid not null references public.crm_profiles(user_id) on delete cascade,
 day date not null,
 weekend boolean not null,
 cycle integer,
 message jsonb,
 primary key(user_id,day)
);
alter table crm_private.letter_recipient enable row level security;
alter table crm_private.letter_catalog enable row level security;
alter table crm_private.letter_pair_day enable row level security;
alter table crm_private.letter_user_day enable row level security;
revoke all on crm_private.letter_recipient,crm_private.letter_catalog,crm_private.letter_pair_day,
 crm_private.letter_user_day from public,anon,authenticated;

create or replace function crm_private.letter_validate(body jsonb) returns void
language plpgsql set search_path='' as $$
begin
 if body is null or octet_length(body::text)>250000 or
    jsonb_typeof(body->'messages') is distinct from 'array' or jsonb_typeof(body->'pairs') is distinct from 'array' or
    coalesce(body->>'frequency','') !~ '^[0-4]$' then
  raise exception 'Проверьте коллекции и частоту от 0 до 4';
 end if;
 if exists(select from jsonb_array_elements(body->'messages') m where
    coalesce(m->>'id','') !~ '^[a-zA-Z0-9_-]{1,80}$' or
    coalesce(m->>'audience','') not in ('master','coo','founder') or
    coalesce(m->>'category','') not in ('humor','warm','care','personal') or
    coalesce(m->>'kind','') not in ('ordinary','family') or
    (m->>'audience'='master' and m->>'kind'='family') or
    jsonb_typeof(m->'enabled') is distinct from 'boolean' or
    (m ? 'weekend' and jsonb_typeof(m->'weekend') is distinct from 'boolean') or
    length(btrim(coalesce(m->>'text',''))) not between 1 and 700 or
    length(coalesce(m->>'author',''))>140 or length(coalesce(m->>'signature',''))>180) then
  raise exception 'Проверьте заполнение послания и его аудиторию';
 end if;
 if exists(select from jsonb_array_elements(body->'pairs') m where
    coalesce(m->>'id','') !~ '^[a-zA-Z0-9_-]{1,80}$' or
    jsonb_typeof(m->'enabled') is distinct from 'boolean' or
    length(btrim(coalesce(m->>'founderMessage',''))) not between 1 and 700 or
    length(btrim(coalesce(m->>'cooMessage',''))) not between 1 and 700 or
    length(coalesce(m->>'founderSignature',''))>180 or length(coalesce(m->>'cooSignature',''))>180) then
  raise exception 'У синхронной пары нужны оба послания';
 end if;
 if exists(select from jsonb_array_elements((body->'messages')||(body->'pairs')) m group by m->>'id' having count(*)>1) then
  raise exception 'В коллекции повторяется идентификатор';
 end if;
end
$$;

create or replace function crm_private.letter_sync_day(d date, frequency integer) returns boolean
language sql immutable set search_path='' as $$
 select extract(isodow from d)::int in (
  select candidate from generate_series(1,4) candidate
  order by md5((d-(extract(isodow from d)::int-1))::text||':'||candidate::text),candidate
  limit frequency
 )
$$;

create or replace function crm_private.letter_fill_pairs(until_day date, first_day date) returns void
language plpgsql set search_path='' as $$
declare
 d date;
 monday date;
 config jsonb;
 frequency integer;
 cycle_no integer;
 choice jsonb;
begin
 select coalesce(max(day)+1,first_day),coalesce(max(cycle),1) into d,cycle_no from crm_private.letter_pair_day;
 while d<=until_day loop
  select body into config from crm_private.letter_catalog where effective_from<=d order by effective_from desc limit 1;
  monday:=d-(extract(isodow from d)::int-1);
  select (body->>'frequency')::int into frequency from crm_private.letter_catalog where effective_from<=monday order by effective_from desc limit 1;
  frequency:=coalesce(frequency,(config->>'frequency')::int,0);
  choice:=null;
  if crm_private.letter_sync_day(d,frequency) then
   select m into choice from jsonb_array_elements(config->'pairs') m
   where m->'enabled'='true'::jsonb and not exists(
    select from crm_private.letter_pair_day prev where prev.cycle=cycle_no and prev.message->>'id'=m->>'id')
   order by md5(cycle_no::text||':'||(m->>'id')),m->>'id' limit 1;
   if choice is null and exists(select from jsonb_array_elements(config->'pairs') m where m->'enabled'='true'::jsonb) then
    cycle_no:=cycle_no+1;
    select m into choice from jsonb_array_elements(config->'pairs') m
    where m->'enabled'='true'::jsonb order by
      coalesce(m->>'id'=(select message->>'id' from crm_private.letter_pair_day where message is not null order by day desc limit 1),false),
      md5(cycle_no::text||':'||(m->>'id')),m->>'id' limit 1;
   end if;
  end if;
  insert into crm_private.letter_pair_day values(d,case when choice is not null then cycle_no end,choice);
  d:=d+1;
 end loop;
end
$$;

create or replace function crm_private.letter_choose(pool jsonb, person uuid, cycle_no integer, weekend_slot boolean)
returns jsonb language sql stable set search_path='' as $$
 with used as (
  select message->>'id' id,message->>'category' category
  from crm_private.letter_user_day where user_id=person and cycle=cycle_no and weekend=weekend_slot
 ), candidates as (
  select m,m->>'category' category from jsonb_array_elements(pool) m
  where not exists(select from used where id=m->>'id')
 ), weights(category,weight) as (values ('humor',40),('warm',30),('care',20),('personal',10)),
 eligible as (select w.* from weights w where exists(select from candidates c where c.category=w.category)),
 recent as (
  select message->>'category' category from crm_private.letter_user_day
  where user_id=person and cycle is not null and weekend=weekend_slot order by day desc limit 2
 )
 select c.m from candidates c join eligible e using(category)
 order by
  coalesce(c.m->>'id'=(select message->>'id' from crm_private.letter_user_day
   where user_id=person and cycle is not null and weekend=weekend_slot order by day desc limit 1),false),
  (select count(*)=2 from recent r where r.category=c.category),
  ((select count(*)+1 from used)*e.weight::numeric/(select sum(weight) from eligible)-
   (select count(*) from used u where u.category=c.category)) desc,
  md5(person::text||':'||cycle_no::text||':'||(c.m->>'id')),c.m->>'id'
 limit 1
$$;

create or replace function crm_private.letter_for_day(person uuid, audience text, today date) returns jsonb
language plpgsql set search_path='' as $$
declare
 first_day date;
 d date;
 config jsonb;
 pool jsonb;
 choice jsonb;
 pair jsonb;
 cycle_no integer;
 weekend_slot boolean;
begin
 perform pg_advisory_xact_lock(773401,2);
 select min(effective_from) into first_day from crm_private.letter_catalog;
 if first_day is null or today<first_day then return null; end if;
 if audience in ('founder','coo') then perform crm_private.letter_fill_pairs(today,first_day); end if;
 select coalesce(max(day)+1,first_day) into d
 from crm_private.letter_user_day where user_id=person;
 while d<=today loop
  weekend_slot:=extract(isodow from d)>=5;
  pair:=null;
  if audience in ('founder','coo') then select message into pair from crm_private.letter_pair_day where day=d; end if;
  if pair is not null then
   choice:=jsonb_build_object('id',pair->>'id','kind','pair',
    'text',pair->>(audience||'Message'),'signature',pair->>(audience||'Signature'));
   insert into crm_private.letter_user_day values(person,d,weekend_slot,null,choice);
  else
   select body into config from crm_private.letter_catalog where effective_from<=d order by effective_from desc limit 1;
   select coalesce(jsonb_agg(m),'[]') into pool from jsonb_array_elements(config->'messages') m
   where m->>'audience'=audience and m->'enabled'='true'::jsonb
    and (coalesce(m->'weekend','false'::jsonb)='true'::jsonb)=weekend_slot;
   select coalesce(max(cycle),1) into cycle_no from crm_private.letter_user_day
   where user_id=person and weekend=weekend_slot;
   choice:=crm_private.letter_choose(pool,person,cycle_no,weekend_slot);
   if choice is null and jsonb_array_length(pool)>0 then
    cycle_no:=cycle_no+1;
    choice:=crm_private.letter_choose(pool,person,cycle_no,weekend_slot);
   end if;
   insert into crm_private.letter_user_day values(person,d,weekend_slot,case when choice is not null then cycle_no end,choice);
  end if;
  d:=d+1;
 end loop;
 select message into choice from crm_private.letter_user_day where user_id=person and day=today;
 return choice;
end
$$;

create or replace function public.crm_daily_letter() returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 p public.crm_profiles;
 audience text;
 today date := (now() at time zone 'Europe/Moscow')::date;
begin
 select * into p from public.crm_profiles where user_id=auth.uid() and active;
 if p.user_id is null then raise exception 'Нет доступа' using errcode='42501'; end if;
 select r.audience into audience from crm_private.letter_recipient r where r.user_id=p.user_id;
 if audience is null and p.role='master' then audience:='master'; end if;
 if audience is null then return null; end if;
 return crm_private.letter_for_day(p.user_id,audience,today);
end
$$;

create or replace function public.crm_daily_letter_admin(p_catalog jsonb default null,p_version uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 today date := (now() at time zone 'Europe/Moscow')::date;
 latest crm_private.letter_catalog;
begin
 if not exists(select from public.crm_profiles where user_id=auth.uid() and active and role='manager') then
  raise exception 'Нет доступа' using errcode='42501';
 end if;
 perform pg_advisory_xact_lock(773401,2);
 select * into latest from crm_private.letter_catalog order by effective_from desc limit 1;
 if p_catalog is not null then
  if latest.version is distinct from p_version then raise exception 'Коллекция уже изменилась. Перезагрузите раздел'; end if;
  perform crm_private.letter_validate(p_catalog);
  insert into crm_private.letter_catalog(effective_from,body) values(today+1,p_catalog)
  on conflict(effective_from) do update set body=excluded.body,version=excluded.version
  returning * into latest;
 end if;
 return jsonb_build_object('catalog',coalesce(latest.body,'{"messages":[],"pairs":[],"frequency":2}'::jsonb),
  'version',latest.version,'effective_from',latest.effective_from);
end
$$;

revoke all on function crm_private.letter_validate(jsonb),crm_private.letter_sync_day(date,integer),
 crm_private.letter_fill_pairs(date,date),crm_private.letter_choose(jsonb,uuid,integer,boolean),
 crm_private.letter_for_day(uuid,text,date) from public,anon,authenticated;

revoke all on function public.crm_daily_letter(),public.crm_daily_letter_admin(jsonb,uuid) from public,anon;
grant execute on function public.crm_daily_letter(),public.crm_daily_letter_admin(jsonb,uuid) to authenticated;
commit;

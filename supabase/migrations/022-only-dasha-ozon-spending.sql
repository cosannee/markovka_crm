-- Dasha may spend and receive only on her Ozon account, including when a client
-- sends a direct finance update instead of using the account selector.
create or replace function crm_private.guard_director_bank_account() returns trigger
language plpgsql security definer set search_path='' as $$
declare p public.crm_profiles; row_data jsonb; account_data jsonb; old_account_data jsonb;
begin
  p:=crm_private.profile();
  if p.user_id is null or p.role<>'director' then
    return case when tg_op='DELETE' then old else new end;
  end if;
  row_data:=case when tg_op='DELETE' then old.data else new.data end;
  if tg_op='DELETE' and row_data->>'kind' in ('account','tx') then
    raise exception 'Удалять счета и банковские операции может только Саша' using errcode='42501';
  end if;
  if row_data->>'kind'='account' then
    raise exception 'Настройки счетов доступны только Саше' using errcode='42501';
  end if;
  if row_data->>'kind'='tx' then
    if row_data->>'type'='transfer' then
      raise exception 'Переводы между счетами доступны только Саше' using errcode='42501';
    end if;
    select data into account_data from public.finance where id=row_data->>'accountId';
    if account_data is null or lower(btrim(account_data->>'name')) not in ('озон банк','озон банк даша')
       or coalesce(account_data->>'owner','dasha')<>'dasha' then
      raise exception 'Даше доступен только счёт «Озон Банк Даша»' using errcode='42501';
    end if;
    if tg_op='UPDATE' and old.data->>'kind'='tx' then
      select data into old_account_data from public.finance where id=old.data->>'accountId';
      if old_account_data is null or lower(btrim(old_account_data->>'name')) not in ('озон банк','озон банк даша')
         or coalesce(old_account_data->>'owner','dasha')<>'dasha' then
        raise exception 'Операции других счетов Даше доступны только для просмотра' using errcode='42501';
      end if;
    end if;
  end if;
  return case when tg_op='DELETE' then old else new end;
end $$;

revoke all on function crm_private.guard_director_bank_account() from public,anon,authenticated;

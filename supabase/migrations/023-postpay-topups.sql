-- Allow a later embroidery/accessory addition to create a second payout for the same order.
-- The original transfer remains in finance history; only the unpaid difference is paid.
do $migration$
declare
  definition text := pg_get_functiondef('public.crm_finance_action(text,text,jsonb)'::regprocedure);
  old_part text;
  new_part text;
  changes text[][] := array[
    array[$old$if j->>kindflag='true' then raise exception 'Эта часть уже выплачена';end if;$old$,
          $new$if j->>kindflag='true' and (k<>'postpay' or not (j->'financePayments'->'postpay' ? 'amount')) then raise exception 'Эта часть уже выплачена';end if;$new$],
    array[$old$   amount:=case k when 'postpay' then greatest(0,crm_private.fin_num(c,'master')-paid_adv) else crm_private.fin_num(c,k) end;$old$,
          $new$   amount:=case k when 'postpay' then greatest(0,case when j->>'master'='Александра' and j->>'postpayPaid'='true' and j->'financePayments'->'postpay' ? 'baselineMaster' then crm_private.fin_num(crm_private.fin_calc(j||jsonb_build_object('postpayPaid',false)),'master')-crm_private.fin_num(j->'financePayments'->'postpay','baselineMaster') else crm_private.fin_num(c,'master')-paid_adv-crm_private.fin_paid(j,'postpay',c) end) else crm_private.fin_num(c,k) end;$new$],
    array[$old$   lineid:=oid||':'||k;line_cash:=amount;funding:='[]';$old$,
          $new$   lineid:=oid||':'||k||':'||p_id;line_cash:=amount;funding:='[]';$new$],
    array[$old$   j:=jsonb_set(j,'{financePayments}',coalesce(j->'financePayments','{}')||jsonb_build_object(k,jsonb_build_object('amount',amount,'txId',txid,'lineId',lineid,'recipient',who,'at',ms,'calculation',c)),true)||jsonb_build_object(kindflag,true);$old$,
          $new$   old_payment:=j->'financePayments'->k;
   j:=jsonb_set(j,'{financePayments}',coalesce(j->'financePayments','{}')||jsonb_build_object(k,jsonb_build_object('amount',case when k='postpay' then crm_private.fin_paid(j,'postpay',c)+amount else amount end,'lastAmount',amount,'txId',txid,'lineId',lineid,'recipient',who,'at',ms,'calculation',c,'baselineMaster',case when k='postpay' and j->>'master'='Александра' then crm_private.fin_num(crm_private.fin_calc(j||jsonb_build_object('postpayPaid',false)),'master') else null end,'history',case when k='postpay' and j->>'postpayPaid'='true' and old_payment is not null then jsonb_build_array(old_payment) else '[]'::jsonb end)),true)||jsonb_build_object(kindflag,true);$new$],
    array[$old$  amount:=case when old_payment ? 'amount' then crm_private.fin_num(old_payment,'amount') else crm_private.fin_num(p_payload,'amount') end;$old$,
          $new$  amount:=case when old_payment ? 'lastAmount' then crm_private.fin_num(old_payment,'lastAmount') when old_payment ? 'amount' then crm_private.fin_num(old_payment,'amount') else crm_private.fin_num(p_payload,'amount') end;$new$],
    array[$old$  j:=jsonb_set(j,'{financePayments}',coalesce(j->'financePayments','{}')||jsonb_build_object(k,jsonb_build_object('amount',0,'canceledAt',ms)),true)||jsonb_build_object(kindflag,false,'financeCancellationHistory',coalesce(j->'financeCancellationHistory','[]')||jsonb_build_array(jsonb_build_object('id',p_id,'kind',k,'mode',mode,'amount',amount,'recipient',recipient,'txId',txid,'reason',reason,'at',ms,'by',p.name)));$old$,
          $new$  j:=jsonb_set(j,'{financePayments}',coalesce(j->'financePayments','{}')||jsonb_build_object(k,case when k='postpay' and jsonb_array_length(coalesce(old_payment->'history','[]'::jsonb))>0 then old_payment->'history'->(jsonb_array_length(old_payment->'history')-1) else jsonb_build_object('amount',0,'canceledAt',ms) end),true)||jsonb_build_object(kindflag,case when k='postpay' and jsonb_array_length(coalesce(old_payment->'history','[]'::jsonb))>0 then true else false end,'financeCancellationHistory',coalesce(j->'financeCancellationHistory','[]')||jsonb_build_array(jsonb_build_object('id',p_id,'kind',k,'mode',mode,'amount',amount,'recipient',recipient,'txId',txid,'reason',reason,'at',ms,'by',p.name)));$new$]
  ];
  pair text[];
begin
  foreach pair slice 1 in array changes loop
    old_part := pair[1]; new_part := pair[2];
    if strpos(definition,old_part)=0 then
      if strpos(definition,new_part)>0 then continue; end if;
      raise exception 'Unexpected finance function version; top-up change not applied';
    end if;
    if strpos(substr(definition,strpos(definition,old_part)+length(old_part)),old_part)>0 then
      raise exception 'Ambiguous finance function; top-up change not applied';
    end if;
    definition := replace(definition,old_part,new_part);
  end loop;
  execute definition;
  -- Existing paid Alexandra orders start from their current item composition.
  -- Earlier edits cannot be distinguished from already paid work without a prior snapshot.
  perform set_config('crm.finance_action','yes',true);
  update public.orders o
  set data=jsonb_set(o.data,'{financePayments,postpay,baselineMaster}',
    to_jsonb(crm_private.fin_num(crm_private.fin_calc(o.data||jsonb_build_object('postpayPaid',false)),'master')),true)
  where o.data->>'master'='Александра' and o.data->>'postpayPaid'='true'
    and o.data->'financePayments'->'postpay' ? 'amount'
    and not (o.data->'financePayments'->'postpay' ? 'baselineMaster');
end
$migration$;

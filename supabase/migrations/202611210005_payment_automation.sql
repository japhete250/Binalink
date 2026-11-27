alter table public.payments
  drop constraint if exists payments_provider_check;

alter table public.payments
  add constraint payments_provider_check
  check (provider in ('MTN_MOMO', 'AIRTEL_MONEY', 'BANK_OF_KIGALI', 'MOCK'));

create or replace function public.prevent_confirmed_financial_edits()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  old_row jsonb;
begin
  old_row := to_jsonb(old);
  if tg_table_name = 'contributions'
     and old_row ->> 'status' = 'CONFIRMED'
     and not (
       auth.role() = 'service_role'
       and new.status = 'REVERSED'
     ) then
    raise exception 'Confirmed contributions are immutable; create a reversal or adjustment';
  elsif tg_table_name = 'transactions'
     and old_row ->> 'status' = 'COMPLETED'
     and not (
       auth.role() = 'service_role'
       and new.status = 'REVERSED'
     ) then
    raise exception 'Completed transactions are immutable; create a reversal or adjustment';
  elsif tg_table_name = 'ledger_entries' and exists (
    select 1 from public.transactions t where t.id = (old_row ->> 'transaction_id')::uuid and t.status = 'COMPLETED'
  ) then
    raise exception 'Ledger entries for completed transactions are immutable';
  elsif tg_table_name = 'loan_repayments' and old_row ->> 'paid_at' is not null then
    raise exception 'Recorded repayments are immutable; create a reversal or adjustment';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function public.initiate_contribution_payment(
  p_contribution_id uuid,
  p_provider text
)
returns table (
  payment_id uuid,
  request_ref text,
  transaction_id uuid,
  amount numeric,
  currency char(3),
  payment_status text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  contribution public.contributions%rowtype;
  cycle_group_id uuid;
  existing_transaction_id uuid;
  existing_transaction_status public.transaction_status;
  new_transaction_id uuid;
  new_payment_id uuid;
  request_reference text;
  normalized_provider text := upper(trim(p_provider));
begin
  if auth.uid() is null then
    raise exception 'Sign in before initiating a payment';
  end if;
  if normalized_provider not in ('MTN_MOMO', 'AIRTEL_MONEY', 'BANK_OF_KIGALI', 'MOCK') then
    raise exception 'Unsupported payment provider';
  end if;

  select c.* into contribution
  from public.contributions c
  where c.id = p_contribution_id
  for update of c;

  if not found or contribution.user_id <> auth.uid() or contribution.status <> 'PENDING' then
    raise exception 'Pending contribution was not found for this account';
  end if;

  select sc.group_id into cycle_group_id
  from public.savings_cycles sc
  where sc.id = contribution.cycle_id;

  if not public.is_active_group_member(cycle_group_id) then
    raise exception 'Active group membership is required';
  end if;

  select id, status into existing_transaction_id, existing_transaction_status
  from public.transactions
  where reference = 'CONTRIBUTION:' || p_contribution_id::text
  limit 1;

  if existing_transaction_status = 'COMPLETED' then
    raise exception 'This contribution already has a completed transaction';
  end if;

  if found and exists (
    select 1
    from public.payments
    where transaction_id = existing_transaction_id
      and status in ('PENDING', 'PROCESSING')
  ) then
    raise exception 'A payment request is already pending for this contribution';
  end if;

  request_reference := 'BL-' || replace(gen_random_uuid()::text, '-', '');

  if existing_transaction_id is not null then
    update public.transactions
    set status = 'PENDING',
        completed_at = null,
        description = 'Contribution payment reinitiated'
    where id = existing_transaction_id;
    new_transaction_id := existing_transaction_id;
  else
    insert into public.transactions (
      user_id, group_id, type, amount, currency, status, reference, description
    )
    values (
      auth.uid(), cycle_group_id, 'CONTRIBUTION', contribution.amount, contribution.currency,
      'PENDING', 'CONTRIBUTION:' || p_contribution_id::text,
      'Contribution payment initiated'
    )
    returning id into new_transaction_id;
  end if;

  insert into public.payments (
    transaction_id, provider, request_ref, status, requested_at
  )
  values (
    new_transaction_id, normalized_provider::text, request_reference, 'PENDING', now()
  )
  returning id into new_payment_id;

  update public.contributions
  set payment_ref = request_reference,
      submitted_at = now()
  where id = p_contribution_id;

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (
    auth.uid(), 'CONTRIBUTION_PAYMENT_INITIATED', 'payments', new_payment_id,
    jsonb_build_object(
      'contribution_id', p_contribution_id,
      'transaction_id', new_transaction_id,
      'provider', normalized_provider
    )
  );

  return query
  select new_payment_id, request_reference, new_transaction_id,
         contribution.amount, contribution.currency, 'PENDING'::text;
end;
$$;

create or replace function public.reconcile_payment(
  p_request_ref text,
  p_callback_ref text,
  p_status text,
  p_provider_payload jsonb default '{}'::jsonb
)
returns table (
  payment_id uuid,
  payment_status text,
  contribution_id uuid,
  already_processed boolean
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  payment_record public.payments%rowtype;
  transaction_record public.transactions%rowtype;
  contribution_record public.contributions%rowtype;
  normalized_status text := upper(trim(p_status));
  normalized_callback_ref text := nullif(trim(p_callback_ref), '');
  reversal_transaction_id uuid;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Payment reconciliation is restricted';
  end if;
  if p_request_ref is null or length(trim(p_request_ref)) = 0 then
    raise exception 'Payment request reference is required';
  end if;
  if normalized_status not in ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'REVERSED') then
    raise exception 'Unsupported payment status';
  end if;

  select * into payment_record
  from public.payments
  where request_ref = p_request_ref
  for update;

  if not found then
    raise exception 'Payment request was not found';
  end if;

  if payment_record.status = 'COMPLETED'
     and normalized_status = 'COMPLETED'
     and (payment_record.callback_ref is not null
          or normalized_callback_ref is not null) then
    select c.id into contribution_record
    from public.contributions c
    where c.transaction_id = payment_record.transaction_id;

    return query
    select payment_record.id, payment_record.status::text,
           contribution_record.id, true;
    return;
  end if;

  if payment_record.status in ('FAILED', 'REVERSED') then
    select c.id into contribution_record
    from public.contributions c
    where c.transaction_id = payment_record.transaction_id;

    return query
    select payment_record.id, payment_record.status::text,
           contribution_record.id, true;
    return;
  end if;

  select * into transaction_record
  from public.transactions
  where id = payment_record.transaction_id;

  select c.* into contribution_record
  from public.contributions c
  where c.transaction_id = payment_record.transaction_id;

  if normalized_status = 'COMPLETED' then
    if normalized_callback_ref is null then
      raise exception 'A provider callback reference is required';
    end if;

    update public.payments
    set callback_ref = normalized_callback_ref,
        status = 'COMPLETED',
        completed_at = now(),
        reconciled_at = now(),
        reconciliation_status = 'MATCHED',
        reconciliation_note = 'Confirmed by provider callback',
        provider_payload = coalesce(p_provider_payload, '{}'::jsonb)
    where id = payment_record.id;

    insert into public.ledger_entries (transaction_id, account_code, debit, credit)
    select payment_record.transaction_id,
           'GROUP_CASH:' || transaction_record.group_id::text,
           transaction_record.amount, 0
    where not exists (
      select 1
      from public.ledger_entries
      where transaction_id = payment_record.transaction_id
        and account_code = 'GROUP_CASH:' || transaction_record.group_id::text
    );

    insert into public.ledger_entries (transaction_id, account_code, debit, credit)
    select payment_record.transaction_id,
           'MEMBER_SAVINGS:' || transaction_record.user_id::text,
           0, transaction_record.amount
    where not exists (
      select 1
      from public.ledger_entries
      where transaction_id = payment_record.transaction_id
        and account_code = 'MEMBER_SAVINGS:' || transaction_record.user_id::text
    );

    update public.transactions
    set status = 'COMPLETED',
        completed_at = now()
    where id = payment_record.transaction_id;

    update public.contributions
    set status = 'CONFIRMED',
        paid_at = now(),
        transaction_id = payment_record.transaction_id
    where id in (
      select c.id
      from public.contributions c
      where c.payment_ref = p_request_ref
         and c.status = 'PENDING'
    );

  elsif normalized_status = 'FAILED' then
    update public.payments
    set callback_ref = normalized_callback_ref,
        status = 'FAILED',
        reconciled_at = now(),
        reconciliation_status = 'MISMATCHED',
        reconciliation_note = 'Provider reported failure',
        provider_payload = coalesce(p_provider_payload, '{}'::jsonb)
    where id = payment_record.id;

    update public.transactions
    set status = 'FAILED'
    where id = payment_record.transaction_id;

  elsif normalized_status = 'REVERSED' then
    if payment_record.status <> 'COMPLETED' then
      raise exception 'Only a completed payment can be reversed';
    end if;

    insert into public.transactions (
      user_id, group_id, type, amount, currency, status, reference,
      description, completed_at
    )
    values (
      transaction_record.user_id, transaction_record.group_id, 'REFUND',
      transaction_record.amount, transaction_record.currency, 'PENDING',
      'PAYMENT_REVERSAL:' || payment_record.request_ref,
      'Payment reversed by provider', null
    )
    returning id into reversal_transaction_id;

    insert into public.ledger_entries (transaction_id, account_code, debit, credit)
    values
      (reversal_transaction_id,
       'GROUP_CASH:' || transaction_record.group_id::text,
       0, transaction_record.amount),
      (reversal_transaction_id,
       'MEMBER_SAVINGS:' || transaction_record.user_id::text,
       transaction_record.amount, 0);

    update public.transactions
    set status = 'COMPLETED',
        completed_at = now()
    where id = reversal_transaction_id;

    update public.transactions
    set status = 'REVERSED'
    where id = payment_record.transaction_id;

    update public.payments
    set callback_ref = normalized_callback_ref,
        status = 'REVERSED',
        reconciled_at = now(),
        reconciliation_status = 'MATCHED',
        reconciliation_note = 'Payment reversed by provider',
        provider_payload = coalesce(p_provider_payload, '{}'::jsonb)
    where id = payment_record.id;

    update public.contributions
    set status = 'REVERSED',
        paid_at = null
    where payment_ref = p_request_ref;

  else
    update public.payments
    set callback_ref = normalized_callback_ref,
        status = normalized_status::public.payment_status,
        reconciled_at = case when normalized_status = 'PROCESSING' then reconciled_at else now() end,
        provider_payload = coalesce(p_provider_payload, '{}'::jsonb)
    where id = payment_record.id;
  end if;

  select c.id into contribution_record
  from public.contributions c
  where c.payment_ref = p_request_ref
  limit 1;

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (
    null, 'PAYMENT_RECONCILED', 'payments', payment_record.id,
    jsonb_build_object(
      'request_ref', p_request_ref,
      'callback_ref', normalized_callback_ref,
      'status', normalized_status
    )
  );

  return query
  select payment_record.id, normalized_status,
         contribution_record.id, false;
end;
$$;

revoke all on function public.initiate_contribution_payment(uuid, text) from public, anon, authenticated;
revoke all on function public.reconcile_payment(text, text, text, jsonb) from public, anon, authenticated;

grant execute on function public.initiate_contribution_payment(uuid, text) to authenticated;
grant execute on function public.reconcile_payment(text, text, text, jsonb) to service_role;

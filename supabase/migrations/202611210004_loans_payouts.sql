-- Secure financial workflow RPCs and direct-write restrictions.

create or replace function public.request_loan(
  p_group_id uuid,
  p_principal numeric,
  p_purpose text,
  p_due_date date
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  group_record public.savings_groups%rowtype;
  settings_record public.group_settings%rowtype;
  savings_minor numeric(18,2);
  repayment_amount numeric(18,2);
  new_loan_id uuid;
begin
  if current_user_id is null or not public.is_active_group_member(p_group_id) then
    raise exception 'Active group membership is required';
  end if;

  select * into group_record
  from public.savings_groups
  where id = p_group_id;
  if not found or group_record.status <> 'ACTIVE' then
    raise exception 'The group must be active';
  end if;
  select * into settings_record
  from public.group_settings
  where group_id = p_group_id;
  if not found then
    raise exception 'Group loan settings were not found';
  end if;
  if p_principal is null or p_principal <= 0 then
    raise exception 'Loan principal must be greater than zero';
  end if;
  if p_purpose is null or length(trim(p_purpose)) not between 3 and 500 then
    raise exception 'Loan purpose must be between 3 and 500 characters';
  end if;
  if p_due_date is null or p_due_date <= current_date or p_due_date > (current_date + interval '365 days')::date then
    raise exception 'Loan due date is invalid';
  end if;

  select coalesce(sum(credit) - sum(debit), 0)
  into savings_minor
  from public.ledger_entries
  where account_code = 'MEMBER_SAVINGS:' || current_user_id::text;

  if p_principal > savings_minor * settings_record.max_loan_multiple then
    raise exception 'Loan principal exceeds the configured savings multiple';
  end if;

  repayment_amount := round(p_principal * (1 + settings_record.default_interest_rate / 100), 2);
  insert into public.loans (
    group_id, borrower_id, principal, interest_rate, currency,
    repayment_amount, status, purpose, due_date
  )
  values (
    p_group_id, current_user_id, p_principal, settings_record.default_interest_rate,
    group_record.currency, repayment_amount, 'PENDING', trim(p_purpose), p_due_date
  )
  returning id into new_loan_id;

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (
    current_user_id, 'LOAN_REQUESTED', 'loans', new_loan_id,
    jsonb_build_object('group_id', p_group_id, 'principal', p_principal)
  );
  return new_loan_id;
end;
$$;

create or replace function public.review_loan(
  p_loan_id uuid,
  p_decision text,
  p_reason text default ''
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  loan_record public.loans%rowtype;
begin
  select * into loan_record
  from public.loans
  where id = p_loan_id
  for update;

  if not found or loan_record.status <> 'PENDING' then
    raise exception 'Pending loan was not found';
  end if;
  if not public.is_group_leader(loan_record.group_id) then
    raise exception 'Only an active group leader can review loans';
  end if;
  if p_decision not in ('APPROVED', 'REJECTED') then
    raise exception 'Decision must be APPROVED or REJECTED';
  end if;

  update public.loans
  set status = p_decision::public.loan_status,
      approved_at = case when p_decision = 'APPROVED' then now() else null end
  where id = p_loan_id;

  insert into public.loan_approvals (
    loan_id, reviewer_id, decision, reason
  )
  values (
    p_loan_id, auth.uid(), p_decision::public.loan_decision, left(coalesce(p_reason, ''), 500)
  );

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (
    auth.uid(),
    case when p_decision = 'APPROVED' then 'LOAN_APPROVED' else 'LOAN_REJECTED' end,
    'loans', p_loan_id,
    jsonb_build_object('group_id', loan_record.group_id, 'reason', left(coalesce(p_reason, ''), 500))
  );
end;
$$;

create or replace function public.disburse_loan(p_loan_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  loan_record public.loans%rowtype;
  new_transaction_id uuid;
  group_cash numeric(18,2);
begin
  select * into loan_record
  from public.loans
  where id = p_loan_id
  for update;

  if not found or loan_record.status <> 'APPROVED' then
    raise exception 'Approved loan was not found';
  end if;
  if not public.is_group_leader(loan_record.group_id) then
    raise exception 'Only an active group leader can disburse loans';
  end if;

  select coalesce(sum(debit) - sum(credit), 0)
  into group_cash
  from public.ledger_entries
  where account_code = 'GROUP_CASH:' || loan_record.group_id::text;
  if loan_record.principal > group_cash then
    raise exception 'The group has insufficient cash for this loan';
  end if;

  insert into public.transactions (
    user_id, group_id, type, amount, currency, status, reference, description, completed_at
  )
  values (
    loan_record.borrower_id, loan_record.group_id, 'LOAN_DISBURSEMENT',
    loan_record.principal, loan_record.currency, 'COMPLETED',
    'LOAN_DISBURSEMENT:' || p_loan_id::text,
    'Loan disbursement', now()
  )
  returning id into new_transaction_id;

  insert into public.ledger_entries (transaction_id, account_code, debit, credit)
  values
    (new_transaction_id, 'GROUP_CASH:' || loan_record.group_id::text, 0, loan_record.principal),
    (new_transaction_id, 'MEMBER_LOAN:' || loan_record.borrower_id::text, loan_record.principal, 0);

  update public.loans
  set status = 'DISBURSED',
      disbursement_transaction_id = new_transaction_id
  where id = p_loan_id;

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (
    auth.uid(), 'LOAN_DISBURSED', 'loans', p_loan_id,
    jsonb_build_object('group_id', loan_record.group_id, 'transaction_id', new_transaction_id)
  );
  return new_transaction_id;
end;
$$;

create or replace function public.record_loan_repayment(
  p_loan_id uuid,
  p_amount numeric,
  p_payment_ref text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  loan_record public.loans%rowtype;
  repaid_amount numeric(18,2);
  outstanding_amount numeric(18,2);
  new_transaction_id uuid;
  new_repayment_id uuid;
  normalized_reference text := nullif(trim(p_payment_ref), '');
begin
  if auth.uid() is null then
    raise exception 'Sign in before recording a repayment';
  end if;
  select * into loan_record
  from public.loans
  where id = p_loan_id
  for update;

  if not found or loan_record.status <> 'DISBURSED' or loan_record.borrower_id <> auth.uid() then
    raise exception 'Disbursed loan was not found for this account';
  end if;
  if not public.is_active_group_member(loan_record.group_id) then
    raise exception 'Active group membership is required';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Repayment amount must be greater than zero';
  end if;
  if normalized_reference is not null and length(normalized_reference) > 128 then
    raise exception 'Payment reference must be 128 characters or fewer';
  end if;

  select coalesce(sum(amount), 0)
  into repaid_amount
  from public.loan_repayments
  where loan_id = p_loan_id;
  outstanding_amount := loan_record.repayment_amount - repaid_amount;

  if p_amount > outstanding_amount then
    raise exception 'Repayment exceeds the outstanding balance';
  end if;

  insert into public.transactions (
    user_id, group_id, type, amount, currency, status, reference, description, completed_at
  )
  values (
    loan_record.borrower_id, loan_record.group_id, 'LOAN_REPAYMENT',
    p_amount, loan_record.currency, 'COMPLETED',
    'LOAN_REPAYMENT:' || p_loan_id::text || ':' || gen_random_uuid()::text,
    'Loan repayment', now()
  )
  returning id into new_transaction_id;

  insert into public.ledger_entries (transaction_id, account_code, debit, credit)
  values
    (new_transaction_id, 'GROUP_CASH:' || loan_record.group_id::text, p_amount, 0),
    (new_transaction_id, 'MEMBER_LOAN:' || loan_record.borrower_id::text, 0, p_amount);

  insert into public.loan_repayments (
    loan_id, user_id, amount, paid_at, payment_ref, transaction_id
  )
  values (
    p_loan_id, loan_record.borrower_id, p_amount, now(), normalized_reference, new_transaction_id
  )
  returning id into new_repayment_id;

  if repaid_amount + p_amount >= loan_record.repayment_amount then
    update public.loans
    set status = 'REPAID'
    where id = p_loan_id;
  end if;

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (
    auth.uid(), 'LOAN_REPAYMENT_RECORDED', 'loan_repayments', new_repayment_id,
    jsonb_build_object('loan_id', p_loan_id, 'transaction_id', new_transaction_id)
  );
  return new_transaction_id;
end;
$$;

create or replace function public.schedule_payout(
  p_group_id uuid,
  p_recipient_id uuid,
  p_amount numeric,
  p_scheduled_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_payout_id uuid;
begin
  if not public.is_group_leader(p_group_id) then
    raise exception 'Only an active group leader can schedule payouts';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Payout amount must be greater than zero';
  end if;
  if p_scheduled_at is null or p_scheduled_at <= now() then
    raise exception 'Payout schedule must be in the future';
  end if;
  if not exists (
    select 1
    from public.group_members
    where group_id = p_group_id
      and user_id = p_recipient_id
      and status = 'ACTIVE'
  ) then
    raise exception 'Payout recipient must be an active group member';
  end if;

  insert into public.payouts (
    group_id, recipient_id, amount, currency, scheduled_at, status
  )
  select p_group_id, p_recipient_id, p_amount, currency, p_scheduled_at, 'SCHEDULED'
  from public.savings_groups
  where id = p_group_id
  returning id into new_payout_id;

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (
    auth.uid(), 'PAYOUT_SCHEDULED', 'payouts', new_payout_id,
    jsonb_build_object('group_id', p_group_id, 'recipient_id', p_recipient_id)
  );
  return new_payout_id;
end;
$$;

create or replace function public.confirm_payout(p_payout_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  payout_record public.payouts%rowtype;
  new_transaction_id uuid;
  group_cash numeric(18,2);
begin
  select * into payout_record
  from public.payouts
  where id = p_payout_id
  for update;

  if not found or payout_record.status not in ('SCHEDULED', 'PENDING') then
    raise exception 'Scheduled payout was not found';
  end if;
  if not public.is_group_leader(payout_record.group_id) then
    raise exception 'Only an active group leader can confirm payouts';
  end if;

  select coalesce(sum(debit) - sum(credit), 0)
  into group_cash
  from public.ledger_entries
  where account_code = 'GROUP_CASH:' || payout_record.group_id::text;
  if payout_record.amount > group_cash then
    raise exception 'The group has insufficient cash for this payout';
  end if;

  insert into public.transactions (
    user_id, group_id, type, amount, currency, status, reference, description, completed_at
  )
  values (
    payout_record.recipient_id, payout_record.group_id, 'PAYOUT',
    payout_record.amount, payout_record.currency, 'COMPLETED',
    'PAYOUT:' || p_payout_id::text,
    'Rotating group payout', now()
  )
  returning id into new_transaction_id;

  insert into public.ledger_entries (transaction_id, account_code, debit, credit)
  values
    (new_transaction_id, 'GROUP_CASH:' || payout_record.group_id::text, 0, payout_record.amount),
    (new_transaction_id, 'MEMBER_PAYOUT:' || payout_record.recipient_id::text, payout_record.amount, 0);

  update public.payouts
  set status = 'PAID',
      paid_at = now(),
      transaction_id = new_transaction_id
  where id = p_payout_id;

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (
    auth.uid(), 'PAYOUT_PAID', 'payouts', p_payout_id,
    jsonb_build_object('group_id', payout_record.group_id, 'transaction_id', new_transaction_id)
  );
  return new_transaction_id;
end;
$$;

revoke insert, update, delete on public.loans, public.loan_repayments,
  public.transactions, public.ledger_entries, public.payouts,
  public.payments, public.loan_approvals
from authenticated;

revoke all on function public.request_loan(uuid, numeric, text, date) from public, anon, authenticated;
revoke all on function public.review_loan(uuid, text, text) from public, anon, authenticated;
revoke all on function public.disburse_loan(uuid) from public, anon, authenticated;
revoke all on function public.record_loan_repayment(uuid, numeric, text) from public, anon, authenticated;
revoke all on function public.schedule_payout(uuid, uuid, numeric, timestamptz) from public, anon, authenticated;
revoke all on function public.confirm_payout(uuid) from public, anon, authenticated;

grant execute on function public.request_loan(uuid, numeric, text, date) to authenticated;
grant execute on function public.review_loan(uuid, text, text) to authenticated;
grant execute on function public.disburse_loan(uuid) to authenticated;
grant execute on function public.record_loan_repayment(uuid, numeric, text) to authenticated;
grant execute on function public.schedule_payout(uuid, uuid, numeric, timestamptz) to authenticated;
grant execute on function public.confirm_payout(uuid) to authenticated;

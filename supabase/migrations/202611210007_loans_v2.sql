alter type public.loan_status add value if not exists 'REPAYING';
alter type public.loan_status add value if not exists 'COMPLETED';

create table public.loan_settings (
  group_id uuid primary key references public.savings_groups (id) on delete cascade,
  interest_rate_percent numeric(8,4) not null default 2.5000 check (interest_rate_percent >= 0),
  interest_type text not null default 'FLAT' check (interest_type in ('FLAT', 'REDUCING_BALANCE')),
  max_loan_multiple numeric(8,4) not null default 3 check (max_loan_multiple > 0),
  max_repayment_months integer not null default 12 check (max_repayment_months between 1 and 60),
  late_penalty_percent numeric(8,4) not null default 0 check (late_penalty_percent >= 0),
  approvals_required integer not null default 1 check (approvals_required >= 1),
  approvals_mode text not null default 'COUNT' check (approvals_mode in ('COUNT', 'MAJORITY')),
  allow_active_loan_repeat boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.loans
  add column if not exists repayment_months integer,
  add column if not exists note text not null default '',
  add column if not exists disbursed_at timestamptz,
  add column if not exists penalty_amount numeric(18,2) not null default 0;

alter table public.loan_repayments
  add column if not exists status text not null default 'CONFIRMED'
    check (status in ('PENDING', 'CONFIRMED', 'REJECTED')),
  add column if not exists requested_at timestamptz,
  add column if not exists confirmed_at timestamptz,
  add column if not exists confirmed_by uuid references public.users (id),
  add column if not exists rejection_reason text;

create table public.loan_repayment_schedules (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans (id) on delete restrict,
  installment_number integer not null check (installment_number > 0),
  due_date date not null,
  principal_amount numeric(18,2) not null check (principal_amount >= 0),
  interest_amount numeric(18,2) not null check (interest_amount >= 0),
  penalty_amount numeric(18,2) not null default 0 check (penalty_amount >= 0),
  paid_amount numeric(18,2) not null default 0 check (paid_amount >= 0),
  status text not null default 'PENDING' check (status in ('PENDING', 'PARTIAL', 'PAID', 'OVERDUE')),
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (loan_id, installment_number)
);

create table public.loan_reminders (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans (id) on delete cascade,
  schedule_id uuid references public.loan_repayment_schedules (id) on delete cascade,
  kind text not null check (kind in ('BEFORE_DUE', 'ON_DUE', 'AFTER_DUE')),
  sent_at timestamptz,
  channel text not null default 'IN_APP',
  created_at timestamptz not null default now()
);

insert into public.loan_settings (
  group_id, interest_rate_percent, interest_type, max_loan_multiple,
  max_repayment_months, late_penalty_percent, approvals_required,
  approvals_mode, allow_active_loan_repeat
)
select gs.group_id,
  coalesce((gs.other_rules->>'interest_rate_percent')::numeric, 2.5000),
  coalesce(gs.other_rules->>'interest_type', 'FLAT'),
  gs.max_loan_multiple,
  12,
  coalesce((gs.other_rules->>'late_penalty_percent')::numeric, 0),
  1,
  'MAJORITY',
  false
from public.group_settings gs
-- Legacy group_settings can outlive a group in databases with inconsistent historical data.
join public.savings_groups sg on sg.id = gs.group_id
on conflict (group_id) do nothing;

alter table public.loan_settings enable row level security;
alter table public.loan_repayment_schedules enable row level security;
alter table public.loan_reminders enable row level security;

create policy loan_settings_read_member on public.loan_settings for select to authenticated
using (public.is_admin() or public.is_active_group_member(group_id));
create policy loan_settings_manage_leader on public.loan_settings for all to authenticated
using (public.is_group_leader(group_id)) with check (public.is_group_leader(group_id));

create policy loan_schedule_read_member on public.loan_repayment_schedules for select to authenticated
using (exists (
  select 1 from public.loans l
  where l.id = loan_id and (l.borrower_id = auth.uid() or public.is_active_group_member(l.group_id))
));
create policy loan_schedule_manage_leader on public.loan_repayment_schedules for all to authenticated
using (exists (
  select 1 from public.loans l where l.id = loan_id and public.is_group_leader(l.group_id)
))
with check (exists (
  select 1 from public.loans l where l.id = loan_id and public.is_group_leader(l.group_id)
));

create policy loan_reminders_read_member on public.loan_reminders for select to authenticated
using (exists (
  select 1 from public.loans l
  where l.id = loan_id and (l.borrower_id = auth.uid() or public.is_active_group_member(l.group_id))
));

create index loan_settings_group_idx on public.loan_settings (group_id);
create index loan_schedule_loan_due_idx on public.loan_repayment_schedules (loan_id, due_date);
create index loan_schedule_overdue_idx on public.loan_repayment_schedules (status, due_date);
create index loan_reminders_loan_idx on public.loan_reminders (loan_id, sent_at);

create trigger set_loan_settings_updated_at before update on public.loan_settings
for each row execute function public.set_updated_at();
create trigger set_loan_schedule_updated_at before update on public.loan_repayment_schedules
for each row execute function public.set_updated_at();

create or replace function public.required_loan_approvals(p_group_id uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
    when ls.approvals_mode = 'MAJORITY'
      then ((select count(*) from public.group_members gm
             where gm.group_id = p_group_id and gm.role = 'GROUP_LEADER' and gm.status = 'ACTIVE') / 2 + 1)
    else ls.approvals_required
  end
  from public.loan_settings ls
  where ls.group_id = p_group_id
$$;

create or replace function public.preview_loan(
  p_group_id uuid,
  p_amount numeric,
  p_repayment_months integer
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  settings_record public.loan_settings%rowtype;
  member_savings numeric(18,2);
  group_cash numeric(18,2);
  interest numeric(18,2);
  total numeric(18,2);
begin
  if auth.uid() is null or not public.is_active_group_member(p_group_id) then
    raise exception 'Active group membership is required';
  end if;
  select * into settings_record from public.loan_settings where group_id = p_group_id;
  if not found then raise exception 'Loan settings were not found'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Loan amount must be greater than zero'; end if;
  if p_repayment_months is null or p_repayment_months < 1 or p_repayment_months > settings_record.max_repayment_months then
    raise exception 'Repayment period is outside the configured limit';
  end if;

  select coalesce(sum(credit) - sum(debit), 0)
  into member_savings
  from public.ledger_entries
  where account_code = 'MEMBER_SAVINGS:' || auth.uid()::text;
  select coalesce(sum(debit) - sum(credit), 0)
  into group_cash
  from public.ledger_entries
  where account_code = 'GROUP_CASH:' || p_group_id::text;

  if p_amount > member_savings * settings_record.max_loan_multiple then
    raise exception 'Loan amount exceeds the configured savings multiple';
  end if;
  if p_amount > group_cash then raise exception 'The group has insufficient available cash'; end if;

  if exists (
    select 1 from public.loans
    where group_id = p_group_id and borrower_id = auth.uid()
      and status in ('PENDING', 'APPROVED', 'DISBURSED', 'REPAYING')
  ) and not settings_record.allow_active_loan_repeat then
    raise exception 'An active or unpaid loan prevents a repeat application';
  end if;
  if exists (
    select 1 from public.loan_repayment_schedules s
    join public.loans l on l.id = s.loan_id
    where l.group_id = p_group_id and l.borrower_id = auth.uid()
      and s.status = 'OVERDUE'
  ) then raise exception 'No loan application is allowed while a loan is overdue'; end if;

  if settings_record.interest_type = 'FLAT' then
    interest := round(p_amount * settings_record.interest_rate_percent / 100 * p_repayment_months, 2);
  else
    interest := round(p_amount * settings_record.interest_rate_percent / 100 * (p_repayment_months + 1) / 2, 2);
  end if;
  total := p_amount + interest;

  return jsonb_build_object(
    'principal', p_amount,
    'interest', interest,
    'total', total,
    'monthly_installment', round(total / p_repayment_months, 2),
    'member_savings', member_savings,
    'group_cash', group_cash,
    'interest_type', settings_record.interest_type,
    'interest_rate_percent', settings_record.interest_rate_percent
  );
end;
$$;

create or replace function public.request_loan_v2(
  p_group_id uuid,
  p_principal numeric,
  p_repayment_months integer,
  p_purpose text,
  p_note text default ''
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  preview jsonb;
  new_loan_id uuid;
  settings_record public.loan_settings%rowtype;
  due_date date := (current_date + (coalesce(p_repayment_months, 1) || ' months')::interval)::date;
begin
  preview := public.preview_loan(p_group_id, p_principal, p_repayment_months);
  select * into settings_record from public.loan_settings where group_id = p_group_id;
  if p_purpose is null or length(trim(p_purpose)) not between 3 and 500 then
    raise exception 'Loan purpose must be between 3 and 500 characters';
  end if;
  if p_note is not null and length(p_note) > 1000 then
    raise exception 'Loan note is too long';
  end if;
  insert into public.loans (
    group_id, borrower_id, principal, interest_rate, currency,
    repayment_amount, repayment_months, status, purpose, note, due_date
  )
  select p_group_id, auth.uid(), p_principal, settings_record.interest_rate_percent,
    currency, (preview->>'total')::numeric, p_repayment_months,
    'PENDING', trim(p_purpose), left(coalesce(p_note, ''), 1000), due_date
  from public.savings_groups where id = p_group_id
  returning id into new_loan_id;

  insert into public.notifications (user_id, title, message)
  select gm.user_id, 'New loan request', 'A member submitted a loan request for RWF ' || round(p_principal)::text
  from public.group_members gm
  where gm.group_id = p_group_id and gm.role = 'GROUP_LEADER' and gm.status = 'ACTIVE';

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (
    auth.uid(), 'LOAN_REQUESTED', 'loans', new_loan_id,
    jsonb_build_object('group_id', p_group_id, 'principal', p_principal,
      'repayment_months', p_repayment_months, 'preview', preview)
  );
  return new_loan_id;
end;
$$;

create or replace function public.review_loan_v2(
  p_loan_id uuid,
  p_decision text,
  p_reason text default ''
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  loan_record public.loans%rowtype;
  approvals_needed integer;
  approve_count integer;
begin
  select * into loan_record from public.loans where id = p_loan_id for update;
  if not found or loan_record.status <> 'PENDING' then raise exception 'Pending loan was not found'; end if;
  if not public.is_group_leader(loan_record.group_id) then raise exception 'Only a group leader can review loans'; end if;
  if loan_record.borrower_id = auth.uid() then raise exception 'A leader cannot approve or reject their own loan'; end if;
  if p_decision not in ('APPROVED', 'REJECTED') then raise exception 'Invalid decision'; end if;
  if exists (
    select 1 from public.loan_approvals
    where loan_id = p_loan_id and reviewer_id = auth.uid()
  ) then raise exception 'This leader has already reviewed the loan'; end if;

  insert into public.loan_approvals (loan_id, reviewer_id, decision, reason)
  values (p_loan_id, auth.uid(), p_decision::public.loan_decision, left(coalesce(p_reason, ''), 500));

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (
    auth.uid(), case when p_decision = 'APPROVED' then 'LOAN_APPROVED' else 'LOAN_REJECTED' end,
    'loans', p_loan_id,
    jsonb_build_object('group_id', loan_record.group_id, 'reason', left(coalesce(p_reason, ''), 500))
  );

  if p_decision = 'REJECTED' then
    update public.loans set status = 'REJECTED' where id = p_loan_id;
    insert into public.notifications (user_id, title, message)
    values (loan_record.borrower_id, 'Loan rejected',
      'Your loan application was rejected.' || case when coalesce(p_reason, '') <> '' then ' Reason: ' || left(p_reason, 500) else '' end);
    return 'REJECTED';
  end if;

  approvals_needed := public.required_loan_approvals(loan_record.group_id);
  select count(*) into approve_count
  from public.loan_approvals
  where loan_id = p_loan_id and decision = 'APPROVED';

  if approve_count >= approvals_needed then
    update public.loans set status = 'APPROVED', approved_at = now() where id = p_loan_id;
    insert into public.notifications (user_id, title, message)
    values (loan_record.borrower_id, 'Loan approved',
      'Your loan request reached the required approvals and is ready for disbursement.');
    return 'APPROVED';
  end if;
  return 'PENDING';
end;
$$;

create or replace function public.disburse_loan_v2(p_loan_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  loan_record public.loans%rowtype;
  new_transaction_id uuid;
  group_cash numeric(18,2);
  schedule_count integer := coalesce((select repayment_months from public.loans where id = p_loan_id), 1);
  principal_per_month numeric(18,2);
  interest_per_month numeric(18,2);
  remaining_principal numeric(18,2);
  month_index integer;
  due_month date;
begin
  select * into loan_record from public.loans where id = p_loan_id for update;
  if not found or loan_record.status <> 'APPROVED' then raise exception 'Approved loan was not found'; end if;
  if not public.is_group_leader(loan_record.group_id) then raise exception 'Only a group leader can disburse loans'; end if;
  select coalesce(sum(debit) - sum(credit), 0)
  into group_cash
  from public.ledger_entries
  where account_code = 'GROUP_CASH:' || loan_record.group_id::text;
  if loan_record.principal > group_cash then raise exception 'The group has insufficient cash'; end if;

  insert into public.transactions (
    user_id, group_id, type, amount, currency, status, reference, description, completed_at
  )
  values (
    loan_record.borrower_id, loan_record.group_id, 'LOAN_DISBURSEMENT',
    loan_record.principal, loan_record.currency, 'COMPLETED',
    'LOAN_DISBURSEMENT:' || p_loan_id::text, 'Loan disbursement', now()
  )
  returning id into new_transaction_id;

  insert into public.ledger_entries (transaction_id, account_code, debit, credit)
  values
    (new_transaction_id, 'GROUP_CASH:' || loan_record.group_id::text, 0, loan_record.principal),
    (new_transaction_id, 'MEMBER_LOAN:' || loan_record.borrower_id::text, loan_record.principal, 0);

  remaining_principal := loan_record.principal;
  principal_per_month := round(loan_record.principal / schedule_count, 2);
  interest_per_month := round((loan_record.repayment_amount - loan_record.principal) / schedule_count, 2);

  for month_index in 1..schedule_count loop
    due_month := (current_date + (month_index || ' months')::interval)::date;
    if month_index = schedule_count then
      principal_per_month := remaining_principal;
    end if;
    insert into public.loan_repayment_schedules (
      loan_id, installment_number, due_date, principal_amount, interest_amount
    )
    values (
      p_loan_id, month_index, due_month, principal_per_month,
      interest_per_month
    );
    remaining_principal := remaining_principal - principal_per_month;
  end loop;

  update public.loans
  set status = 'DISBURSED', disbursement_transaction_id = new_transaction_id,
      disbursed_at = now(), due_date = (current_date + (schedule_count || ' months')::interval)::date
  where id = p_loan_id;

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (
    auth.uid(), 'LOAN_DISBURSED', 'loans', p_loan_id,
    jsonb_build_object('group_id', loan_record.group_id, 'transaction_id', new_transaction_id)
  );
  return new_transaction_id;
end;
$$;

revoke insert, update, delete on public.loan_settings,
  public.loan_repayment_schedules, public.loan_reminders from authenticated;
revoke all on function public.required_loan_approvals(uuid) from public, anon, authenticated;
revoke all on function public.preview_loan(uuid, numeric, integer) from public, anon, authenticated;
revoke all on function public.request_loan_v2(uuid, numeric, integer, text, text) from public, anon, authenticated;
revoke all on function public.review_loan_v2(uuid, text, text) from public, anon, authenticated;
revoke all on function public.disburse_loan_v2(uuid) from public, anon, authenticated;

grant execute on function public.required_loan_approvals(uuid) to authenticated;
grant execute on function public.preview_loan(uuid, numeric, integer) to authenticated;
grant execute on function public.request_loan_v2(uuid, numeric, integer, text, text) to authenticated;
grant execute on function public.review_loan_v2(uuid, text, text) to authenticated;
grant execute on function public.disburse_loan_v2(uuid) to authenticated;

create or replace function public.update_loan_settings(
  p_group_id uuid,
  p_interest_rate_percent numeric,
  p_interest_type text,
  p_max_loan_multiple numeric,
  p_max_repayment_months integer,
  p_late_penalty_percent numeric,
  p_approvals_required integer,
  p_approvals_mode text,
  p_allow_active_loan_repeat boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_group_leader(p_group_id) then
    raise exception 'Only a group leader can update loan settings';
  end if;
  if p_interest_rate_percent is null or p_interest_rate_percent < 0
    or p_interest_type not in ('FLAT', 'REDUCING_BALANCE')
    or p_max_loan_multiple is null or p_max_loan_multiple <= 0
    or p_max_repayment_months is null or p_max_repayment_months not between 1 and 60
    or p_late_penalty_percent is null or p_late_penalty_percent < 0
    or p_approvals_required is null or p_approvals_required < 1
    or p_approvals_mode not in ('COUNT', 'MAJORITY') then
    raise exception 'Invalid loan settings';
  end if;

  insert into public.loan_settings (
    group_id, interest_rate_percent, interest_type, max_loan_multiple,
    max_repayment_months, late_penalty_percent, approvals_required,
    approvals_mode, allow_active_loan_repeat
  )
  values (
    p_group_id, p_interest_rate_percent, p_interest_type, p_max_loan_multiple,
    p_max_repayment_months, p_late_penalty_percent, p_approvals_required,
    p_approvals_mode, coalesce(p_allow_active_loan_repeat, false)
  )
  on conflict (group_id) do update set
    interest_rate_percent = excluded.interest_rate_percent,
    interest_type = excluded.interest_type,
    max_loan_multiple = excluded.max_loan_multiple,
    max_repayment_months = excluded.max_repayment_months,
    late_penalty_percent = excluded.late_penalty_percent,
    approvals_required = excluded.approvals_required,
    approvals_mode = excluded.approvals_mode,
    allow_active_loan_repeat = excluded.allow_active_loan_repeat;

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (
    auth.uid(), 'LOAN_SETTINGS_UPDATED', 'loan_settings', p_group_id,
    jsonb_build_object(
      'interest_rate_percent', p_interest_rate_percent,
      'interest_type', p_interest_type,
      'max_loan_multiple', p_max_loan_multiple,
      'max_repayment_months', p_max_repayment_months,
      'late_penalty_percent', p_late_penalty_percent,
      'approvals_required', p_approvals_required,
      'approvals_mode', p_approvals_mode,
      'allow_active_loan_repeat', coalesce(p_allow_active_loan_repeat, false)
    )
  );
end;
$$;

create or replace function public.request_loan_repayment(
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
  new_repayment_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in before submitting a repayment'; end if;
  select * into loan_record from public.loans where id = p_loan_id for update;
  if not found or loan_record.status not in ('DISBURSED', 'REPAYING') or loan_record.borrower_id <> auth.uid() then
    raise exception 'Active loan was not found for this account';
  end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Repayment amount must be greater than zero'; end if;

  insert into public.loan_repayments (
    loan_id, user_id, amount, payment_ref, status, requested_at
  )
  values (
    p_loan_id, auth.uid(), p_amount, nullif(trim(p_payment_ref), ''), 'PENDING', now()
  )
  returning id into new_repayment_id;

  insert into public.notifications (user_id, title, message)
  select gm.user_id, 'Repayment submitted',
    'A member submitted a repayment of RWF ' || round(p_amount)::text
  from public.group_members gm
  where gm.group_id = loan_record.group_id and gm.role = 'GROUP_LEADER' and gm.status = 'ACTIVE';

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (
    auth.uid(), 'LOAN_REPAYMENT_REQUESTED', 'loan_repayments', new_repayment_id,
    jsonb_build_object('loan_id', p_loan_id, 'amount', p_amount)
  );
  return new_repayment_id;
end;
$$;

create or replace function public.record_loan_repayment_leader(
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
  new_transaction_id uuid;
  new_repayment_id uuid;
  paid_total numeric(18,2);
begin
  select * into loan_record from public.loans where id = p_loan_id for update;
  if not found or loan_record.status not in ('DISBURSED', 'REPAYING') then
    raise exception 'Active loan was not found';
  end if;
  if not public.is_group_leader(loan_record.group_id) then
    raise exception 'Only a group leader can record repayments';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Repayment amount must be greater than zero';
  end if;

  insert into public.transactions (
    user_id, group_id, type, amount, currency, status, reference, description, completed_at
  )
  values (
    loan_record.borrower_id, loan_record.group_id, 'LOAN_REPAYMENT',
    p_amount, loan_record.currency, 'COMPLETED',
    'LOAN_REPAYMENT:' || loan_record.id::text || ':' || gen_random_uuid()::text,
    'Loan repayment recorded by leader', now()
  )
  returning id into new_transaction_id;

  insert into public.ledger_entries (transaction_id, account_code, debit, credit)
  values
    (new_transaction_id, 'GROUP_CASH:' || loan_record.group_id::text, p_amount, 0),
    (new_transaction_id, 'MEMBER_LOAN:' || loan_record.borrower_id::text, 0, p_amount);

  insert into public.loan_repayments (
    loan_id, user_id, amount, paid_at, payment_ref, transaction_id,
    status, requested_at, confirmed_at, confirmed_by
  )
  values (
    p_loan_id, loan_record.borrower_id, p_amount, now(), nullif(trim(p_payment_ref), ''),
    new_transaction_id, 'CONFIRMED', now(), now(), auth.uid()
  )
  returning id into new_repayment_id;

  select coalesce(sum(amount), 0) into paid_total
  from public.loan_repayments
  where loan_id = p_loan_id and status = 'CONFIRMED';

  if paid_total >= loan_record.repayment_amount then
    update public.loans set status = 'REPAID' where id = p_loan_id;
  else
    update public.loans set status = 'REPAYING' where id = p_loan_id;
  end if;

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (
    auth.uid(), 'LOAN_REPAYMENT_RECORDED', 'loan_repayments', new_repayment_id,
    jsonb_build_object('loan_id', p_loan_id, 'amount', p_amount,
      'transaction_id', new_transaction_id)
  );
  return new_transaction_id;
end;
$$;

create or replace function public.confirm_loan_repayment(
  p_repayment_id uuid,
  p_reject_reason text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  repayment_record public.loan_repayments%rowtype;
  loan_record public.loans%rowtype;
  new_transaction_id uuid;
  paid_total numeric(18,2);
begin
  select * into repayment_record from public.loan_repayments where id = p_repayment_id for update;
  if not found or repayment_record.status <> 'PENDING' then raise exception 'Pending repayment was not found'; end if;
  select * into loan_record from public.loans where id = repayment_record.loan_id for update;
  if not public.is_group_leader(loan_record.group_id) then raise exception 'Only a group leader can confirm repayments'; end if;

  if p_reject_reason is not null and length(trim(p_reject_reason)) > 0 then
    update public.loan_repayments
    set status = 'REJECTED', rejection_reason = left(trim(p_reject_reason), 500)
    where id = p_repayment_id;
    insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
    values (
      auth.uid(), 'LOAN_REPAYMENT_REJECTED', 'loan_repayments', p_repayment_id,
      jsonb_build_object('loan_id', loan_record.id, 'reason', left(trim(p_reject_reason), 500))
    );
    return;
  end if;

  insert into public.transactions (
    user_id, group_id, type, amount, currency, status, reference, description, completed_at
  )
  values (
    loan_record.borrower_id, loan_record.group_id, 'LOAN_REPAYMENT',
    repayment_record.amount, loan_record.currency, 'COMPLETED',
    'LOAN_REPAYMENT:' || loan_record.id::text || ':' || gen_random_uuid()::text,
    'Loan repayment', now()
  )
  returning id into new_transaction_id;

  insert into public.ledger_entries (transaction_id, account_code, debit, credit)
  values
    (new_transaction_id, 'GROUP_CASH:' || loan_record.group_id::text, repayment_record.amount, 0),
    (new_transaction_id, 'MEMBER_LOAN:' || loan_record.borrower_id::text, 0, repayment_record.amount);

  update public.loan_repayments
  set status = 'CONFIRMED', paid_at = now(), confirmed_at = now(),
      confirmed_by = auth.uid(), transaction_id = new_transaction_id
  where id = p_repayment_id;

  select coalesce(sum(amount), 0) into paid_total
  from public.loan_repayments
  where loan_id = loan_record.id and status = 'CONFIRMED';

  update public.loan_repayments set status = 'CONFIRMED'
  where id = p_repayment_id;

  with target_schedule as (
    select id
    from public.loan_repayment_schedules
    where loan_id = loan_record.id
      and status in ('PENDING', 'PARTIAL', 'OVERDUE')
    order by due_date, installment_number
    limit 1
  )
  update public.loan_repayment_schedules s
  set paid_amount = least(
        s.paid_amount + repayment_record.amount,
        s.principal_amount + s.interest_amount + s.penalty_amount
      ),
      paid_at = case
        when s.paid_amount + repayment_record.amount >= s.principal_amount + s.interest_amount + s.penalty_amount
        then now() else s.paid_at
      end,
      status = case
        when s.paid_amount + repayment_record.amount >= s.principal_amount + s.interest_amount + s.penalty_amount
        then 'PAID' else 'PARTIAL'
      end
  from target_schedule t
  where s.id = t.id;

  if paid_total >= loan_record.repayment_amount then
    update public.loans set status = 'REPAID' where id = loan_record.id;
  else
    update public.loans set status = 'REPAYING' where id = loan_record.id;
  end if;

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (
    auth.uid(), 'LOAN_REPAYMENT_CONFIRMED', 'loan_repayments', p_repayment_id,
    jsonb_build_object('loan_id', loan_record.id, 'amount', repayment_record.amount,
      'transaction_id', new_transaction_id)
  );
end;
$$;

create or replace function public.update_overdue_loan_repayments()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  changed_count integer;
begin
  update public.loan_repayment_schedules s
  set status = 'OVERDUE',
      penalty_amount = round(
        (principal_amount + interest_amount) *
        coalesce((select late_penalty_percent / 100
                  from public.loan_settings ls
                  join public.loans l on l.group_id = ls.group_id
                  where l.id = s.loan_id), 0),
        2
      )
  from public.loans l
  where s.loan_id = l.id
    and s.status in ('PENDING', 'PARTIAL')
    and s.due_date < current_date;
  get diagnostics changed_count = row_count;
  return changed_count;
end;
$$;

revoke all on function public.update_loan_settings(uuid, numeric, text, numeric, integer, numeric, integer, text, boolean) from public, anon, authenticated;
revoke all on function public.request_loan_repayment(uuid, numeric, text) from public, anon, authenticated;
revoke all on function public.confirm_loan_repayment(uuid, text) from public, anon, authenticated;
revoke all on function public.record_loan_repayment_leader(uuid, numeric, text) from public, anon, authenticated;
revoke all on function public.update_overdue_loan_repayments() from public, anon, authenticated;

grant execute on function public.update_loan_settings(uuid, numeric, text, numeric, integer, numeric, integer, text, boolean) to authenticated;
grant execute on function public.request_loan_repayment(uuid, numeric, text) to authenticated;
grant execute on function public.confirm_loan_repayment(uuid, text) to authenticated;
grant execute on function public.record_loan_repayment_leader(uuid, numeric, text) to authenticated;

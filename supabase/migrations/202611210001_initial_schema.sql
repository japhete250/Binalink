create extension if not exists pgcrypto;

create type public.user_role as enum ('MEMBER', 'GROUP_LEADER', 'ADMIN');
create type public.group_type as enum ('ROTATING', 'SAVINGS_LOANS', 'BOTH');
create type public.membership_role as enum ('MEMBER', 'GROUP_LEADER');
create type public.membership_status as enum ('PENDING', 'ACTIVE', 'SUSPENDED', 'LEFT');
create type public.group_status as enum ('ACTIVE', 'PAUSED', 'CLOSED');
create type public.cycle_status as enum ('UPCOMING', 'ACTIVE', 'COMPLETED', 'CANCELLED');
create type public.contribution_status as enum ('PENDING', 'CONFIRMED', 'FAILED', 'REVERSED');
create type public.loan_status as enum ('PENDING', 'APPROVED', 'REJECTED', 'DISBURSED', 'REPAID', 'DEFAULTED');
create type public.loan_decision as enum ('APPROVED', 'REJECTED');
create type public.transaction_type as enum ('CONTRIBUTION', 'LOAN_DISBURSEMENT', 'LOAN_REPAYMENT', 'PAYOUT', 'FEE', 'REFUND', 'ADJUSTMENT');
create type public.transaction_status as enum ('PENDING', 'COMPLETED', 'FAILED', 'REVERSED');
create type public.payout_status as enum ('SCHEDULED', 'PENDING', 'PAID', 'CANCELLED');
create type public.payment_status as enum ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'REVERSED');
create type public.invitation_status as enum ('PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED');
create type public.reconciliation_status as enum ('UNMATCHED', 'MATCHED', 'MISMATCHED', 'IGNORED');

create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null,
  email text unique,
  phone text not null unique,
  role public.user_role not null default 'MEMBER',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.savings_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  group_type public.group_type not null,
  contribution_amount numeric(18,2) not null check (contribution_amount > 0),
  currency char(3) not null default 'RWF',
  contribution_frequency text not null check (contribution_frequency in ('WEEKLY', 'BIWEEKLY', 'MONTHLY')),
  start_date date not null,
  end_date date,
  status public.group_status not null default 'ACTIVE',
  created_by uuid references public.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or end_date >= start_date)
);

create table public.group_members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete restrict,
  group_id uuid not null references public.savings_groups (id) on delete cascade,
  role public.membership_role not null default 'MEMBER',
  status public.membership_status not null default 'PENDING',
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, group_id)
);

create table public.savings_cycles (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.savings_groups (id) on delete cascade,
  name text not null,
  start_date date not null,
  end_date date not null,
  status public.cycle_status not null default 'UPCOMING',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);

create table public.contributions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete restrict,
  cycle_id uuid not null references public.savings_cycles (id) on delete restrict,
  amount numeric(18,2) not null check (amount > 0),
  currency char(3) not null default 'RWF',
  status public.contribution_status not null default 'PENDING',
  payment_ref text unique,
  due_date date not null,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.loans (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.savings_groups (id) on delete restrict,
  borrower_id uuid not null references public.users (id) on delete restrict,
  principal numeric(18,2) not null check (principal > 0),
  interest_rate numeric(8,4) not null default 0 check (interest_rate >= 0),
  currency char(3) not null default 'RWF',
  repayment_amount numeric(18,2) not null check (repayment_amount >= principal),
  status public.loan_status not null default 'PENDING',
  purpose text not null,
  requested_at timestamptz not null default now(),
  approved_at timestamptz,
  due_date date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.loan_repayments (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans (id) on delete restrict,
  user_id uuid not null references public.users (id) on delete restrict,
  amount numeric(18,2) not null check (amount > 0),
  paid_at timestamptz,
  payment_ref text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users (id) on delete set null,
  group_id uuid references public.savings_groups (id) on delete set null,
  type public.transaction_type not null,
  amount numeric(18,2) not null check (amount > 0),
  currency char(3) not null default 'RWF',
  status public.transaction_status not null default 'PENDING',
  reference text not null unique,
  description text not null default '',
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.contributions
  add column transaction_id uuid unique references public.transactions (id) on delete restrict;
alter table public.loan_repayments
  add column transaction_id uuid unique references public.transactions (id) on delete restrict;
alter table public.loans
  add column disbursement_transaction_id uuid unique references public.transactions (id) on delete restrict;

create table public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions (id) on delete restrict,
  account_code text not null,
  debit numeric(18,2) not null default 0 check (debit >= 0),
  credit numeric(18,2) not null default 0 check (credit >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((debit > 0 and credit = 0) or (credit > 0 and debit = 0))
);

create table public.payouts (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.savings_groups (id) on delete restrict,
  recipient_id uuid not null references public.users (id) on delete restrict,
  amount numeric(18,2) not null check (amount > 0),
  currency char(3) not null default 'RWF',
  scheduled_at timestamptz not null,
  paid_at timestamptz,
  status public.payout_status not null default 'SCHEDULED',
  transaction_id uuid unique references public.transactions (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users (id) on delete cascade,
  title text not null,
  message text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users (id) on delete set null,
  action text not null,
  entity text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  transaction_id uuid references public.transactions (id) on delete restrict,
  provider text not null check (provider in ('MTN_MOMO', 'AIRTEL_MONEY', 'MOCK')),
  provider_transaction_id text,
  request_ref text not null unique,
  callback_ref text unique,
  status public.payment_status not null default 'PENDING',
  requested_at timestamptz not null default now(),
  completed_at timestamptz,
  reconciled_at timestamptz,
  reconciliation_status public.reconciliation_status not null default 'UNMATCHED',
  reconciliation_note text,
  provider_payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.group_invitations (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.savings_groups (id) on delete cascade,
  invitee_phone text,
  invitee_email text,
  token text not null unique default encode(gen_random_bytes(24), 'hex'),
  expires_at timestamptz not null,
  status public.invitation_status not null default 'PENDING',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (invitee_phone is not null or invitee_email is not null)
);

create table public.loan_approvals (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null references public.loans (id) on delete restrict,
  reviewer_id uuid not null references public.users (id) on delete restrict,
  decision public.loan_decision not null,
  reason text not null default '',
  decided_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (loan_id, reviewer_id)
);

create table public.group_settings (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null unique references public.savings_groups (id) on delete cascade,
  late_fee_amount numeric(18,2) not null default 0 check (late_fee_amount >= 0),
  grace_period_days integer not null default 7 check (grace_period_days >= 0),
  max_loan_multiple numeric(8,4) not null default 3 check (max_loan_multiple > 0),
  default_interest_rate numeric(8,4) not null default 0 check (default_interest_rate >= 0),
  payout_order_rule text not null default 'leader_scheduled',
  other_rules jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index group_members_group_status_idx on public.group_members (group_id, status);
create index group_members_user_status_idx on public.group_members (user_id, status);
create index savings_cycles_group_status_idx on public.savings_cycles (group_id, status);
create index contributions_user_cycle_idx on public.contributions (user_id, cycle_id);
create index contributions_cycle_status_due_idx on public.contributions (cycle_id, status, due_date);
create index contributions_transaction_idx on public.contributions (transaction_id) where transaction_id is not null;
create index loans_group_status_idx on public.loans (group_id, status);
create index loans_borrower_status_idx on public.loans (borrower_id, status);
create index loan_repayments_loan_paid_idx on public.loan_repayments (loan_id, paid_at);
create index loan_repayments_transaction_idx on public.loan_repayments (transaction_id) where transaction_id is not null;
create index transactions_user_created_idx on public.transactions (user_id, created_at desc);
create index transactions_group_created_idx on public.transactions (group_id, created_at desc);
create index ledger_entries_transaction_idx on public.ledger_entries (transaction_id);
create index payouts_group_schedule_idx on public.payouts (group_id, scheduled_at);
create index loans_disbursement_transaction_idx on public.loans (disbursement_transaction_id) where disbursement_transaction_id is not null;
create index notifications_user_read_created_idx on public.notifications (user_id, is_read, created_at desc);
create index audit_logs_created_idx on public.audit_logs (created_at desc);
create index audit_logs_entity_idx on public.audit_logs (entity, entity_id);
create index payments_status_created_idx on public.payments (status, created_at);
create index group_invitations_group_status_idx on public.group_invitations (group_id, status);
create index loan_approvals_reviewer_idx on public.loan_approvals (reviewer_id, decided_at desc);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'users', 'savings_groups', 'group_members', 'savings_cycles', 'contributions',
    'loans', 'loan_repayments', 'transactions', 'ledger_entries', 'payouts',
    'notifications', 'audit_logs', 'payments', 'group_invitations',
    'loan_approvals', 'group_settings'
  ] loop
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', table_name);
  end loop;
end;
$$;

create or replace function public.bootstrap_user_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.phone is null or length(trim(new.phone)) = 0 then
    raise exception 'A verified phone number is required to create a BinaLink profile';
  end if;

  insert into public.users (id, full_name, email, phone)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 'BinaLink member'),
    new.email,
    new.phone
  )
  on conflict (id) do update
  set email = excluded.email, phone = excluded.phone;

  return new;
end;
$$;

create trigger on_auth_user_profile_created
after insert or update of phone, email on auth.users
for each row execute function public.bootstrap_user_profile();

create or replace function public.guard_user_privileges()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is not null and auth.role() <> 'service_role'
    and (new.role is distinct from old.role or new.is_active is distinct from old.is_active or new.phone is distinct from old.phone) then
    raise exception 'Role, account status, and phone are managed by trusted server operations';
  end if;
  return new;
end;
$$;

create trigger guard_user_privileges_before_update
before update on public.users
for each row execute function public.guard_user_privileges();

create or replace function public.prevent_audit_log_changes()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'Audit logs are insert-only';
end;
$$;

create trigger audit_logs_insert_only
before update or delete on public.audit_logs
for each row execute function public.prevent_audit_log_changes();

create or replace function public.is_active_group_member(target_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.group_members gm
    where gm.group_id = target_group_id
      and gm.user_id = auth.uid()
      and gm.status = 'ACTIVE'
  );
$$;

create or replace function public.is_group_leader(target_group_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.group_members gm
    where gm.group_id = target_group_id
      and gm.user_id = auth.uid()
      and gm.status = 'ACTIVE'
      and gm.role = 'GROUP_LEADER'
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.users u where u.id = auth.uid() and u.role = 'ADMIN' and u.is_active);
$$;

create or replace function public.prevent_confirmed_financial_edits()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  old_row jsonb;
begin
  old_row := to_jsonb(old);
  if tg_table_name = 'contributions' and old_row ->> 'status' = 'CONFIRMED' then
    raise exception 'Confirmed contributions are immutable; create a reversal or adjustment';
  elsif tg_table_name = 'transactions' and old_row ->> 'status' = 'COMPLETED' then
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

create trigger contributions_immutable
before update or delete on public.contributions
for each row execute function public.prevent_confirmed_financial_edits();
create trigger transactions_immutable
before update or delete on public.transactions
for each row execute function public.prevent_confirmed_financial_edits();
create trigger ledger_entries_immutable
before update or delete on public.ledger_entries
for each row execute function public.prevent_confirmed_financial_edits();
create trigger loan_repayments_immutable
before update or delete on public.loan_repayments
for each row execute function public.prevent_confirmed_financial_edits();

create or replace function public.require_contribution_transaction()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.status = 'CONFIRMED' then
    if new.transaction_id is null or new.paid_at is null or not exists (
      select 1
      from public.transactions t
      join public.savings_cycles sc on sc.id = new.cycle_id
      where t.id = new.transaction_id
        and t.status = 'COMPLETED'
        and t.type = 'CONTRIBUTION'
        and t.user_id = new.user_id
        and t.group_id = sc.group_id
        and t.amount = new.amount
        and t.currency = new.currency
    ) then
      raise exception 'A confirmed contribution must match a completed contribution transaction';
    end if;
  end if;
  return new;
end;
$$;

create trigger confirmed_contribution_requires_transaction
before insert or update on public.contributions
for each row execute function public.require_contribution_transaction();

create or replace function public.assert_transaction_balanced(target_transaction_id uuid)
returns void
language plpgsql
set search_path = public
as $$
declare
  transaction_state public.transaction_status;
  transaction_amount numeric(18,2);
  debit_total numeric(18,2);
  credit_total numeric(18,2);
  entry_count bigint;
begin
  select status, amount into transaction_state, transaction_amount
  from public.transactions where id = target_transaction_id;

  if transaction_state = 'COMPLETED' then
    select coalesce(sum(debit), 0), coalesce(sum(credit), 0), count(*)
    into debit_total, credit_total, entry_count
    from public.ledger_entries where transaction_id = target_transaction_id;

    if entry_count < 2 or debit_total <> credit_total or debit_total <> transaction_amount or debit_total = 0 then
      raise exception 'Completed transaction % must match its amount with balanced, non-zero ledger entries', target_transaction_id;
    end if;
  end if;
end;
$$;

create or replace function public.check_transaction_balance_from_transaction()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  perform public.assert_transaction_balanced(new.id);
  return new;
end;
$$;

create or replace function public.check_transaction_balance_from_entry()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.assert_transaction_balanced(old.transaction_id);
    return old;
  end if;
  perform public.assert_transaction_balanced(new.transaction_id);
  return new;
end;
$$;

create constraint trigger completed_transaction_must_balance
after insert or update on public.transactions
deferrable initially deferred
for each row execute function public.check_transaction_balance_from_transaction();

create constraint trigger ledger_entries_must_balance
after insert or update or delete on public.ledger_entries
deferrable initially deferred
for each row execute function public.check_transaction_balance_from_entry();

alter table public.users enable row level security;
alter table public.savings_groups enable row level security;
alter table public.group_members enable row level security;
alter table public.savings_cycles enable row level security;
alter table public.contributions enable row level security;
alter table public.loans enable row level security;
alter table public.loan_repayments enable row level security;
alter table public.transactions enable row level security;
alter table public.ledger_entries enable row level security;
alter table public.payouts enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;
alter table public.payments enable row level security;
alter table public.group_invitations enable row level security;
alter table public.loan_approvals enable row level security;
alter table public.group_settings enable row level security;

create policy users_read_self on public.users for select to authenticated using (id = auth.uid());
create policy users_update_self on public.users for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
grant select on public.users to authenticated;
grant update (full_name, email) on public.users to authenticated;

create policy savings_groups_read_member on public.savings_groups for select to authenticated
using (public.is_admin() or created_by = auth.uid() or public.is_active_group_member(id));
create policy savings_groups_create_self on public.savings_groups for insert to authenticated
with check (created_by = auth.uid());
create policy savings_groups_update_leader on public.savings_groups for update to authenticated
using (public.is_group_leader(id)) with check (public.is_group_leader(id));

create policy group_members_read_group on public.group_members for select to authenticated
using (public.is_admin() or user_id = auth.uid() or public.is_active_group_member(group_id));
create policy group_members_request_join on public.group_members for insert to authenticated
with check (user_id = auth.uid() and role = 'MEMBER' and status = 'PENDING');
create policy group_members_manage_leader on public.group_members for all to authenticated
using (public.is_group_leader(group_id)) with check (public.is_group_leader(group_id));

create policy savings_cycles_read_group on public.savings_cycles for select to authenticated
using (public.is_admin() or public.is_active_group_member(group_id));
create policy savings_cycles_manage_leader on public.savings_cycles for all to authenticated
using (public.is_group_leader(group_id)) with check (public.is_group_leader(group_id));

create policy contributions_read_member_or_leader on public.contributions for select to authenticated
using (public.is_admin() or user_id = auth.uid() or exists (
  select 1 from public.savings_cycles sc where sc.id = cycle_id and public.is_group_leader(sc.group_id)
));
create policy contributions_record_own_pending on public.contributions for insert to authenticated
with check (user_id = auth.uid() and status = 'PENDING' and exists (
  select 1 from public.savings_cycles sc where sc.id = cycle_id and public.is_active_group_member(sc.group_id)
));
create policy contributions_confirm_leader on public.contributions for update to authenticated
using (exists (select 1 from public.savings_cycles sc where sc.id = cycle_id and public.is_group_leader(sc.group_id)))
with check (exists (select 1 from public.savings_cycles sc where sc.id = cycle_id and public.is_group_leader(sc.group_id)));

create policy loans_read_borrower_or_group on public.loans for select to authenticated
using (public.is_admin() or borrower_id = auth.uid() or public.is_active_group_member(group_id));
create policy loans_request_own on public.loans for insert to authenticated
with check (borrower_id = auth.uid() and status = 'PENDING' and public.is_active_group_member(group_id));
create policy loans_review_leader on public.loans for update to authenticated
using (public.is_group_leader(group_id)) with check (public.is_group_leader(group_id));

create policy repayments_read_related on public.loan_repayments for select to authenticated
using (public.is_admin() or user_id = auth.uid() or exists (
  select 1 from public.loans l where l.id = loan_id and public.is_group_leader(l.group_id)
));
create policy repayments_record_own on public.loan_repayments for insert to authenticated
with check (user_id = auth.uid() and exists (
  select 1 from public.loans l where l.id = loan_id and l.borrower_id = auth.uid() and l.status = 'DISBURSED'
));

create policy transactions_read_owner_or_group on public.transactions for select to authenticated
using (public.is_admin() or user_id = auth.uid() or (group_id is not null and public.is_active_group_member(group_id)));
create policy ledger_read_related on public.ledger_entries for select to authenticated
using (public.is_admin() or exists (
  select 1 from public.transactions t where t.id = transaction_id
    and (t.user_id = auth.uid() or (t.group_id is not null and public.is_active_group_member(t.group_id)))
));

create policy payouts_read_group on public.payouts for select to authenticated
using (public.is_admin() or recipient_id = auth.uid() or public.is_active_group_member(group_id));
create policy payouts_manage_leader on public.payouts for all to authenticated
using (public.is_group_leader(group_id)) with check (public.is_group_leader(group_id));

create policy notifications_read_self on public.notifications for select to authenticated using (user_id = auth.uid());
create policy notifications_mark_read on public.notifications for update to authenticated
using (user_id = auth.uid()) with check (user_id = auth.uid());
grant update (is_read) on public.notifications to authenticated;

create policy audit_logs_admin_read on public.audit_logs for select to authenticated using (public.is_admin());

create policy payments_read_related on public.payments for select to authenticated
using (public.is_admin() or exists (
  select 1 from public.transactions t where t.id = transaction_id
    and (t.user_id = auth.uid() or (t.group_id is not null and public.is_active_group_member(t.group_id)))
));

create policy invitations_read_invitee_or_group on public.group_invitations for select to authenticated
using (public.is_admin() or public.is_group_leader(group_id) or invitee_phone = (
  select u.phone from public.users u where u.id = auth.uid()
) or invitee_email = (
  select u.email from public.users u where u.id = auth.uid()
));
create policy invitations_manage_leader on public.group_invitations for all to authenticated
using (public.is_group_leader(group_id)) with check (public.is_group_leader(group_id));

create policy loan_approvals_read_related on public.loan_approvals for select to authenticated
using (public.is_admin() or reviewer_id = auth.uid() or exists (
  select 1 from public.loans l where l.id = loan_id
    and (l.borrower_id = auth.uid() or public.is_active_group_member(l.group_id))
));
create policy loan_approvals_record_leader on public.loan_approvals for insert to authenticated
with check (reviewer_id = auth.uid() and exists (
  select 1 from public.loans l where l.id = loan_id and public.is_group_leader(l.group_id)
));

create policy group_settings_read_member on public.group_settings for select to authenticated
using (public.is_admin() or public.is_active_group_member(group_id));
create policy group_settings_manage_leader on public.group_settings for all to authenticated
using (public.is_group_leader(group_id)) with check (public.is_group_leader(group_id));

revoke all on public.users, public.savings_groups, public.group_members, public.savings_cycles,
  public.contributions, public.loans, public.loan_repayments, public.transactions,
  public.ledger_entries, public.payouts, public.notifications, public.audit_logs,
  public.payments, public.group_invitations, public.loan_approvals, public.group_settings
from anon, authenticated;

grant select on public.users to authenticated;
grant update (full_name, email) on public.users to authenticated;
grant select on public.savings_groups, public.group_members, public.savings_cycles,
  public.contributions, public.loans, public.loan_repayments, public.transactions,
  public.ledger_entries, public.payouts, public.notifications, public.audit_logs,
  public.payments, public.group_invitations, public.loan_approvals, public.group_settings to authenticated;
grant insert on public.savings_groups, public.group_members, public.savings_cycles,
  public.contributions, public.loans, public.loan_repayments, public.group_invitations,
  public.loan_approvals, public.group_settings to authenticated;
grant update on public.savings_groups, public.group_members, public.savings_cycles,
  public.group_settings, public.group_invitations to authenticated;
grant update (is_read) on public.notifications to authenticated;

alter table public.contributions
  add column submitted_at timestamptz;

update public.contributions
set submitted_at = coalesce(paid_at, created_at)
where status = 'CONFIRMED' and submitted_at is null;

alter table public.contributions
  add constraint confirmed_contributions_were_submitted
  check (status <> 'CONFIRMED' or submitted_at is not null);

create unique index contributions_one_open_cycle_payment_uidx
  on public.contributions (cycle_id, user_id)
  where status in ('PENDING', 'CONFIRMED');
create unique index savings_cycles_one_active_group_uidx
  on public.savings_cycles (group_id)
  where status = 'ACTIVE';
create unique index savings_cycles_period_uidx
  on public.savings_cycles (group_id, start_date, end_date);
create index contributions_cycle_report_idx
  on public.contributions (cycle_id, status, due_date, submitted_at);

create or replace function public.create_savings_cycle(
  p_group_id uuid,
  p_name text,
  p_start_date date,
  p_end_date date,
  p_contribution_due_date date
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  group_record public.savings_groups%rowtype;
  new_cycle_id uuid;
  new_cycle_status public.cycle_status;
begin
  if current_user_id is null or not public.is_group_leader(p_group_id) then
    raise exception 'Only an active group leader can create a cycle';
  end if;

  select * into group_record from public.savings_groups sg where sg.id = p_group_id for update;
  if not found or group_record.status <> 'ACTIVE' then
    raise exception 'The group must be active to create a cycle';
  end if;
  if p_name is null or length(trim(p_name)) not between 3 and 80 then
    raise exception 'Cycle name must be between 3 and 80 characters';
  end if;
  if p_start_date < current_date or p_end_date < p_start_date
    or p_contribution_due_date < p_start_date or p_contribution_due_date > p_end_date then
    raise exception 'Cycle dates are invalid';
  end if;
  if p_start_date < group_record.start_date or (group_record.end_date is not null and p_end_date > group_record.end_date) then
    raise exception 'Cycle dates must fall within the group dates';
  end if;

  new_cycle_status := case when p_start_date > current_date then 'UPCOMING'::public.cycle_status else 'ACTIVE'::public.cycle_status end;
  insert into public.savings_cycles (group_id, name, start_date, end_date, status)
  values (p_group_id, trim(p_name), p_start_date, p_end_date, new_cycle_status)
  returning id into new_cycle_id;

  insert into public.contributions (user_id, cycle_id, amount, currency, status, due_date)
  select gm.user_id, new_cycle_id, group_record.contribution_amount, group_record.currency, 'PENDING', p_contribution_due_date
  from public.group_members gm
  where gm.group_id = p_group_id and gm.status = 'ACTIVE';

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (current_user_id, 'CYCLE_CREATED', 'savings_cycles', new_cycle_id,
    jsonb_build_object('group_id', p_group_id, 'start_date', p_start_date, 'end_date', p_end_date));

  return new_cycle_id;
end;
$$;

create or replace function public.close_savings_cycle(p_cycle_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  cycle_record public.savings_cycles%rowtype;
begin
  select * into cycle_record from public.savings_cycles sc where sc.id = p_cycle_id for update;
  if not found or not public.is_group_leader(cycle_record.group_id) then
    raise exception 'Only an active group leader can close this cycle';
  end if;
  if cycle_record.status <> 'ACTIVE' then
    raise exception 'Only an active cycle can be closed';
  end if;
  if exists (
    select 1 from public.contributions c
    where c.cycle_id = p_cycle_id and c.status <> 'CONFIRMED'
  ) then
    raise exception 'All cycle contributions must be confirmed before closing the cycle';
  end if;

  update public.savings_cycles set status = 'COMPLETED' where id = p_cycle_id;
  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (auth.uid(), 'CYCLE_CLOSED', 'savings_cycles', p_cycle_id,
    jsonb_build_object('group_id', cycle_record.group_id));
end;
$$;

create or replace function public.activate_savings_cycle(p_cycle_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  cycle_record public.savings_cycles%rowtype;
begin
  select * into cycle_record from public.savings_cycles sc where sc.id = p_cycle_id for update;
  if not found or not public.is_group_leader(cycle_record.group_id) then
    raise exception 'Only an active group leader can activate this cycle';
  end if;
  if cycle_record.status <> 'UPCOMING' or current_date < cycle_record.start_date or current_date > cycle_record.end_date then
    raise exception 'Only an upcoming cycle within its dates can be activated';
  end if;
  if exists (select 1 from public.savings_cycles sc where sc.group_id = cycle_record.group_id and sc.status = 'ACTIVE') then
    raise exception 'Close the active cycle before activating another one';
  end if;

  update public.savings_cycles set status = 'ACTIVE' where id = p_cycle_id;
  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (auth.uid(), 'CYCLE_ACTIVATED', 'savings_cycles', p_cycle_id,
    jsonb_build_object('group_id', cycle_record.group_id));
end;
$$;

create or replace function public.record_contribution_payment(
  p_contribution_id uuid,
  p_payment_ref text default null
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  contribution public.contributions%rowtype;
  cycle_group_id uuid;
  normalized_reference text := nullif(trim(p_payment_ref), '');
begin
  if auth.uid() is null then
    raise exception 'Sign in before recording a payment';
  end if;
  select c.* into contribution
  from public.contributions c
  where c.id = p_contribution_id
  for update of c;

  if not found or contribution.user_id <> auth.uid() then
    raise exception 'Contribution was not found for this account';
  end if;
  select sc.group_id into cycle_group_id
  from public.savings_cycles sc
  where sc.id = contribution.cycle_id;
  if contribution.status <> 'PENDING' or contribution.submitted_at is not null then
    raise exception 'This contribution is not awaiting a payment report';
  end if;
  if not public.is_active_group_member(cycle_group_id) then
    raise exception 'Active group membership is required';
  end if;
  if normalized_reference is not null and length(normalized_reference) > 128 then
    raise exception 'Payment reference must be 128 characters or fewer';
  end if;

  update public.contributions
  set payment_ref = normalized_reference, submitted_at = now()
  where id = p_contribution_id;

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (auth.uid(), 'CONTRIBUTION_PAYMENT_REPORTED', 'contributions', p_contribution_id,
    jsonb_build_object('cycle_id', contribution.cycle_id, 'has_reference', normalized_reference is not null));
end;
$$;

create or replace function public.confirm_contribution(p_contribution_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  contribution public.contributions%rowtype;
  cycle_group_id uuid;
  new_transaction_id uuid;
  transaction_reference text;
begin
  select c.* into contribution
  from public.contributions c
  where c.id = p_contribution_id
  for update of c;

  if not found then
    raise exception 'Contribution was not found';
  end if;
  select sc.group_id into cycle_group_id
  from public.savings_cycles sc
  where sc.id = contribution.cycle_id;
  if not public.is_group_leader(cycle_group_id) then
    raise exception 'Only an active group leader can confirm this contribution';
  end if;
  if contribution.status <> 'PENDING' or contribution.submitted_at is null then
    raise exception 'A payment report is required before confirmation';
  end if;
  if not exists (select 1 from public.savings_cycles sc where sc.id = contribution.cycle_id and sc.status = 'ACTIVE') then
    raise exception 'Only contributions in an active cycle can be confirmed';
  end if;

  transaction_reference := 'CONTRIBUTION:' || p_contribution_id::text;
  insert into public.transactions (user_id, group_id, type, amount, currency, status, reference, description, completed_at)
  values (contribution.user_id, cycle_group_id, 'CONTRIBUTION', contribution.amount, contribution.currency,
    'COMPLETED', transaction_reference, 'Confirmed group contribution', now())
  returning id into new_transaction_id;

  insert into public.ledger_entries (transaction_id, account_code, debit, credit)
  values
    (new_transaction_id, 'GROUP_CASH:' || cycle_group_id::text, contribution.amount, 0),
    (new_transaction_id, 'MEMBER_SAVINGS:' || contribution.user_id::text, 0, contribution.amount);

  update public.contributions
  set status = 'CONFIRMED', paid_at = now(), transaction_id = new_transaction_id
  where id = p_contribution_id;

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (auth.uid(), 'CONTRIBUTION_CONFIRMED', 'contributions', p_contribution_id,
    jsonb_build_object('group_id', cycle_group_id, 'transaction_id', new_transaction_id, 'amount', contribution.amount));

  return new_transaction_id;
end;
$$;

create or replace function public.get_cycle_contribution_board(p_cycle_id uuid)
returns table (
  contribution_id uuid,
  member_name text,
  membership_role text,
  is_self boolean,
  amount numeric(18,2),
  currency char(3),
  contribution_status text,
  submitted_at timestamptz,
  due_date date,
  paid_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  target_group_id uuid;
begin
  select sc.group_id into target_group_id from public.savings_cycles sc where sc.id = p_cycle_id;
  if target_group_id is null or (not public.is_active_group_member(target_group_id) and not public.is_admin()) then
    raise exception 'Active group membership is required to view this cycle';
  end if;

  return query
  select c.id, u.full_name, gm.role::text, c.user_id = auth.uid(), c.amount, c.currency,
    c.status::text, c.submitted_at, c.due_date, c.paid_at
  from public.contributions c
  join public.users u on u.id = c.user_id
  join public.group_members gm on gm.user_id = c.user_id and gm.group_id = target_group_id and gm.status = 'ACTIVE'
  where c.cycle_id = p_cycle_id
  order by case when c.status = 'CONFIRMED' then 0 when c.submitted_at is not null then 1 else 2 end,
    c.due_date, u.full_name;
end;
$$;

create or replace function public.review_group_join_request(
  p_membership_id uuid,
  p_decision text,
  p_reason text default ''
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  membership public.group_members%rowtype;
  group_record public.savings_groups%rowtype;
  active_cycle public.savings_cycles%rowtype;
  approved boolean;
begin
  select * into membership from public.group_members gm where gm.id = p_membership_id for update;
  if not found or membership.status <> 'PENDING' then
    raise exception 'Pending membership request was not found';
  end if;
  if auth.uid() is null or not public.is_group_leader(membership.group_id) then
    raise exception 'Only an active group leader can review membership requests';
  end if;
  if p_decision not in ('APPROVE', 'REJECT') then
    raise exception 'Decision must be APPROVE or REJECT';
  end if;

  approved := p_decision = 'APPROVE';
  update public.group_members
  set status = case when approved then 'ACTIVE'::public.membership_status else 'LEFT'::public.membership_status end,
      joined_at = case when approved then now() else null end
  where id = p_membership_id;

  if approved then
    select * into group_record from public.savings_groups sg where sg.id = membership.group_id;
    select * into active_cycle from public.savings_cycles sc
    where sc.group_id = membership.group_id and sc.status = 'ACTIVE'
    for update;
    if found then
      insert into public.contributions (user_id, cycle_id, amount, currency, status, due_date)
      values (membership.user_id, active_cycle.id, group_record.contribution_amount, group_record.currency,
        'PENDING', greatest(current_date, active_cycle.start_date))
      on conflict (cycle_id, user_id) where status in ('PENDING', 'CONFIRMED') do nothing;
    end if;
  end if;

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (auth.uid(), case when approved then 'GROUP_MEMBER_APPROVED' else 'GROUP_MEMBER_REJECTED' end,
    'group_members', p_membership_id, jsonb_build_object('group_id', membership.group_id, 'reason', left(coalesce(p_reason, ''), 500)));
end;
$$;

drop policy contributions_record_own_pending on public.contributions;
drop policy contributions_confirm_leader on public.contributions;
drop policy savings_cycles_manage_leader on public.savings_cycles;

revoke insert, update, delete on public.contributions from authenticated;
revoke insert, update, delete on public.savings_cycles from authenticated;

revoke all on function public.create_savings_cycle(uuid, text, date, date, date) from public, anon, authenticated;
revoke all on function public.close_savings_cycle(uuid) from public, anon, authenticated;
revoke all on function public.activate_savings_cycle(uuid) from public, anon, authenticated;
revoke all on function public.record_contribution_payment(uuid, text) from public, anon, authenticated;
revoke all on function public.confirm_contribution(uuid) from public, anon, authenticated;
revoke all on function public.get_cycle_contribution_board(uuid) from public, anon, authenticated;

grant execute on function public.create_savings_cycle(uuid, text, date, date, date) to authenticated;
grant execute on function public.close_savings_cycle(uuid) to authenticated;
grant execute on function public.activate_savings_cycle(uuid) to authenticated;
grant execute on function public.record_contribution_payment(uuid, text) to authenticated;
grant execute on function public.confirm_contribution(uuid) to authenticated;
grant execute on function public.get_cycle_contribution_board(uuid) to authenticated;
create or replace function public.create_savings_group(
  p_name text,
  p_description text,
  p_group_type text,
  p_contribution_amount numeric,
  p_contribution_frequency text,
  p_start_date date,
  p_end_date date default null,
  p_late_fee_amount numeric default 0,
  p_grace_period_days integer default 7,
  p_max_loan_multiple numeric default 3,
  p_default_interest_rate numeric default 0,
  p_payout_order_rule text default 'leader_scheduled',
  p_other_rules jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_group_id uuid;
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null or not exists (
    select 1 from public.users u where u.id = current_user_id and u.is_active
  ) then
    raise exception 'An active BinaLink profile is required';
  end if;
  if p_name is null or length(trim(p_name)) not between 3 and 80 then
    raise exception 'Group name must be between 3 and 80 characters';
  end if;
  if length(coalesce(p_description, '')) > 500 then
    raise exception 'Group description must be 500 characters or fewer';
  end if;
  if p_group_type not in ('ROTATING', 'SAVINGS_LOANS', 'BOTH') then
    raise exception 'Unsupported group type';
  end if;
  if p_contribution_amount <= 0 then
    raise exception 'Contribution amount must be greater than zero';
  end if;
  if p_contribution_frequency not in ('WEEKLY', 'BIWEEKLY', 'MONTHLY') then
    raise exception 'Unsupported contribution frequency';
  end if;
  if p_start_date < current_date or (p_end_date is not null and p_end_date < p_start_date) then
    raise exception 'Group dates are invalid';
  end if;
  if p_late_fee_amount < 0 or p_grace_period_days not between 0 and 365 or p_max_loan_multiple <= 0 or p_default_interest_rate < 0 then
    raise exception 'Group rules contain an invalid value';
  end if;

  insert into public.savings_groups (
    name, description, group_type, contribution_amount, currency, contribution_frequency,
    start_date, end_date, created_by
  ) values (
    trim(p_name), coalesce(trim(p_description), ''), p_group_type::public.group_type,
    p_contribution_amount, 'RWF', p_contribution_frequency,
    p_start_date, p_end_date, current_user_id
  ) returning id into new_group_id;

  insert into public.group_members (user_id, group_id, role, status, joined_at)
  values (current_user_id, new_group_id, 'GROUP_LEADER', 'ACTIVE', now());

  insert into public.group_settings (
    group_id, late_fee_amount, grace_period_days, max_loan_multiple,
    default_interest_rate, payout_order_rule, other_rules
  ) values (
    new_group_id, p_late_fee_amount, p_grace_period_days, p_max_loan_multiple,
    p_default_interest_rate, coalesce(nullif(trim(p_payout_order_rule), ''), 'leader_scheduled'),
    coalesce(p_other_rules, '{}'::jsonb)
  );

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (current_user_id, 'GROUP_CREATED', 'savings_groups', new_group_id, jsonb_build_object('name', trim(p_name)));

  return new_group_id;
end;
$$;

create or replace function public.create_group_invitation(
  p_group_id uuid,
  p_invitee_phone text default null,
  p_invitee_email text default null,
  p_expiry_days integer default 7
)
returns table (invitation_id uuid, invitation_token text, invitation_expires_at timestamptz)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  normalized_phone text := nullif(trim(p_invitee_phone), '');
  normalized_email text := nullif(lower(trim(p_invitee_email)), '');
  new_invitation_id uuid;
  new_token text;
  new_expiry timestamptz;
begin
  if auth.uid() is null or not public.is_group_leader(p_group_id) then
    raise exception 'Only an active group leader can invite members';
  end if;
  if (normalized_phone is null) = (normalized_email is null) then
    raise exception 'Provide exactly one phone number or email address';
  end if;
  if normalized_phone is not null and normalized_phone !~ '^\+2507[0-9]{8}$' then
    raise exception 'Phone number must use the +250 format';
  end if;
  if normalized_email is not null and normalized_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'Email address is invalid';
  end if;
  if p_expiry_days not between 1 and 30 then
    raise exception 'Invitation expiry must be between 1 and 30 days';
  end if;

  update public.group_invitations i
  set status = 'EXPIRED'
  where i.group_id = p_group_id and i.status = 'PENDING' and i.expires_at <= now();

  if exists (
    select 1
    from public.group_members gm
    join public.users u on u.id = gm.user_id
    where gm.group_id = p_group_id
      and gm.status in ('PENDING', 'ACTIVE', 'SUSPENDED')
      and ((normalized_phone is not null and u.phone = normalized_phone)
        or (normalized_email is not null and lower(u.email) = normalized_email))
  ) then
    raise exception 'This person already has a membership in the group';
  end if;
  if exists (
    select 1 from public.group_invitations i
    where i.group_id = p_group_id and i.status = 'PENDING'
      and ((normalized_phone is not null and i.invitee_phone = normalized_phone)
        or (normalized_email is not null and lower(i.invitee_email) = normalized_email))
  ) then
    raise exception 'A pending invitation already exists for this person';
  end if;

  insert into public.group_invitations (group_id, invitee_phone, invitee_email, expires_at)
  values (p_group_id, normalized_phone, normalized_email, now() + make_interval(days => p_expiry_days))
  returning id, token, expires_at into new_invitation_id, new_token, new_expiry;

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (auth.uid(), 'GROUP_INVITATION_CREATED', 'group_invitations', new_invitation_id,
    jsonb_build_object('group_id', p_group_id, 'channel', case when normalized_phone is not null then 'phone' else 'email' end));

  return query select new_invitation_id, new_token, new_expiry;
end;
$$;

create or replace function public.revoke_group_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  invitation public.group_invitations%rowtype;
begin
  select * into invitation from public.group_invitations i where i.id = p_invitation_id for update;
  if not found or not public.is_group_leader(invitation.group_id) then
    raise exception 'Only a group leader can revoke this invitation';
  end if;
  if invitation.status <> 'PENDING' then
    raise exception 'Only pending invitations can be revoked';
  end if;

  update public.group_invitations set status = 'REVOKED' where id = p_invitation_id;
  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (auth.uid(), 'GROUP_INVITATION_REVOKED', 'group_invitations', p_invitation_id,
    jsonb_build_object('group_id', invitation.group_id));
end;
$$;

create or replace function public.get_group_invitation(p_token text)
returns table (
  group_id uuid,
  group_name text,
  group_description text,
  expires_at timestamptz,
  invitation_status text,
  membership_status text
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select i.group_id, sg.name, sg.description, i.expires_at, i.status::text, gm.status::text
  from public.group_invitations i
  join public.savings_groups sg on sg.id = i.group_id
  left join public.group_members gm on gm.group_id = i.group_id and gm.user_id = auth.uid()
  join public.users u on u.id = auth.uid()
  where i.token = p_token
    and (i.invitee_phone = u.phone or (i.invitee_email is not null and exists (
      select 1 from auth.users au where au.id = u.id and au.email_confirmed_at is not null
        and lower(au.email) = lower(i.invitee_email)
    )))
    and i.status <> 'REVOKED';
$$;

create or replace function public.is_verified_invitee_email(target_email text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select target_email is not null and exists (
    select 1 from auth.users au
    where au.id = auth.uid() and au.email_confirmed_at is not null
      and lower(au.email) = lower(target_email)
  );
$$;

create or replace function public.accept_group_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  invitation public.group_invitations%rowtype;
  current_user_id uuid := auth.uid();
  existing_membership_id uuid;
  existing_status public.membership_status;
begin
  if current_user_id is null then
    raise exception 'Sign in before accepting an invitation';
  end if;

  select * into invitation
  from public.group_invitations i
  where i.token = p_token
  for update;

  if not found or invitation.status <> 'PENDING' or invitation.expires_at <= now() then
    raise exception 'Invitation is unavailable or has expired';
  end if;
  if not exists (
    select 1 from public.users u where u.id = current_user_id
      and (invitation.invitee_phone = u.phone
        or (invitation.invitee_email is not null and exists (
          select 1 from auth.users au where au.id = u.id and au.email_confirmed_at is not null
            and lower(au.email) = lower(invitation.invitee_email)
        )))
  ) then
    raise exception 'This invitation belongs to another account';
  end if;

  select gm.id, gm.status into existing_membership_id, existing_status
  from public.group_members gm
  where gm.group_id = invitation.group_id and gm.user_id = current_user_id
  for update;

  if found and existing_status in ('ACTIVE', 'PENDING', 'SUSPENDED') then
    raise exception 'A membership request or membership already exists';
  elsif found then
    update public.group_members
    set role = 'MEMBER', status = 'PENDING', joined_at = null
    where id = existing_membership_id;
  else
    insert into public.group_members (user_id, group_id, role, status)
    values (current_user_id, invitation.group_id, 'MEMBER', 'PENDING')
    returning id into existing_membership_id;
  end if;

  update public.group_invitations set status = 'ACCEPTED' where id = invitation.id;
  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (current_user_id, 'GROUP_JOIN_REQUESTED', 'group_members', coalesce(existing_membership_id, invitation.id),
    jsonb_build_object('group_id', invitation.group_id, 'invitation_id', invitation.id));

  return invitation.group_id;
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

  insert into public.audit_logs (user_id, action, entity, entity_id, metadata)
  values (auth.uid(), case when approved then 'GROUP_MEMBER_APPROVED' else 'GROUP_MEMBER_REJECTED' end,
    'group_members', p_membership_id, jsonb_build_object('group_id', membership.group_id, 'reason', left(coalesce(p_reason, ''), 500)));
end;
$$;

create or replace function public.get_group_member_directory(p_group_id uuid)
returns table (
  membership_id uuid,
  user_id uuid,
  full_name text,
  role text,
  status text,
  joined_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_active_group_member(p_group_id) and not public.is_admin() then
    raise exception 'Active group membership is required';
  end if;

  return query
  select gm.id, gm.user_id, u.full_name, gm.role::text, gm.status::text, gm.joined_at
  from public.group_members gm
  join public.users u on u.id = gm.user_id
  where gm.group_id = p_group_id
    and (gm.status = 'ACTIVE' or public.is_group_leader(p_group_id) or public.is_admin())
  order by case when gm.status = 'ACTIVE' then 0 else 1 end, u.full_name;
end;
$$;

create unique index if not exists group_invitations_pending_phone_uidx
  on public.group_invitations (group_id, invitee_phone)
  where status = 'PENDING' and invitee_phone is not null;
create unique index if not exists group_invitations_pending_email_uidx
  on public.group_invitations (group_id, lower(invitee_email))
  where status = 'PENDING' and invitee_email is not null;

drop policy group_members_request_join on public.group_members;
drop policy group_members_manage_leader on public.group_members;
drop policy invitations_manage_leader on public.group_invitations;
drop policy invitations_read_invitee_or_group on public.group_invitations;
drop policy savings_groups_create_self on public.savings_groups;
drop policy savings_groups_read_member on public.savings_groups;
drop policy savings_groups_update_leader on public.savings_groups;

create policy savings_groups_read_member on public.savings_groups for select to authenticated
using (public.is_admin() or public.is_active_group_member(id));
create policy invitations_read_invitee_or_group on public.group_invitations for select to authenticated
using (public.is_admin() or public.is_group_leader(group_id)
  or invitee_phone = (select u.phone from public.users u where u.id = auth.uid())
  or public.is_verified_invitee_email(invitee_email));

revoke insert, update, delete on public.group_members from authenticated;
revoke insert, update, delete on public.group_invitations from authenticated;
revoke insert, update, delete on public.savings_groups from authenticated;
revoke update (email) on public.users from authenticated;
grant update (full_name) on public.users to authenticated;

revoke all on function public.create_savings_group(text, text, text, numeric, text, date, date, numeric, integer, numeric, numeric, text, jsonb) from public, anon, authenticated;
revoke all on function public.create_group_invitation(uuid, text, text, integer) from public, anon, authenticated;
revoke all on function public.revoke_group_invitation(uuid) from public, anon, authenticated;
revoke all on function public.get_group_invitation(text) from public, anon, authenticated;
revoke all on function public.is_verified_invitee_email(text) from public, anon, authenticated;
revoke all on function public.accept_group_invitation(text) from public, anon, authenticated;
revoke all on function public.review_group_join_request(uuid, text, text) from public, anon, authenticated;
revoke all on function public.get_group_member_directory(uuid) from public, anon, authenticated;

grant execute on function public.create_savings_group(text, text, text, numeric, text, date, date, numeric, integer, numeric, numeric, text, jsonb) to authenticated;
grant execute on function public.create_group_invitation(uuid, text, text, integer) to authenticated;
grant execute on function public.revoke_group_invitation(uuid) to authenticated;
grant execute on function public.get_group_invitation(text) to authenticated;
grant execute on function public.is_verified_invitee_email(text) to authenticated;
grant execute on function public.accept_group_invitation(text) to authenticated;
grant execute on function public.review_group_join_request(uuid, text, text) to authenticated;
grant execute on function public.get_group_member_directory(uuid) to authenticated;
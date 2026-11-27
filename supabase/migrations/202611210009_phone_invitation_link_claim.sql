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
    -- Phone invitation links are shared as bearer tokens; email invitations stay account-bound.
    and (i.invitee_phone is not null or (i.invitee_email is not null and exists (
      select 1 from auth.users au where au.id = u.id and au.email_confirmed_at is not null
        and lower(au.email) = lower(i.invitee_email)
    )))
    and i.status <> 'REVOKED';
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

  if invitation.invitee_email is not null and not exists (
    select 1 from auth.users au
    where au.id = current_user_id and au.email_confirmed_at is not null
      and lower(au.email) = lower(invitation.invitee_email)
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

revoke all on function public.get_group_invitation(text) from public, anon, authenticated;
revoke all on function public.accept_group_invitation(text) from public, anon, authenticated;
grant execute on function public.get_group_invitation(text) to authenticated;
grant execute on function public.accept_group_invitation(text) to authenticated;

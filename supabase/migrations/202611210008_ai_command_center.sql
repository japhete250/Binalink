create table public.ai_command_logs (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.savings_groups (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  prompt text not null,
  tool_name text,
  result jsonb not null default '{}'::jsonb,
  calculated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

alter table public.ai_command_logs enable row level security;

create policy ai_command_logs_leader_read on public.ai_command_logs for select to authenticated
using (public.is_group_leader(group_id) and user_id = auth.uid());
create policy ai_command_logs_leader_insert on public.ai_command_logs for insert to authenticated
with check (public.is_group_leader(group_id) and user_id = auth.uid());

create index ai_command_logs_group_created_idx
  on public.ai_command_logs (group_id, created_at desc);

revoke insert, update, delete on public.ai_command_logs from authenticated;

create or replace function public.log_ai_command(
  p_group_id uuid,
  p_prompt text,
  p_tool_name text,
  p_result jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_id uuid;
begin
  if auth.uid() is null or not public.is_group_leader(p_group_id) then
    raise exception 'Only an active group leader can use the command center';
  end if;
  if p_prompt is null or length(trim(p_prompt)) not between 3 and 2000 then
    raise exception 'Command must be between 3 and 2000 characters';
  end if;

  insert into public.ai_command_logs (
    group_id, user_id, prompt, tool_name, result, calculated_at
  )
  values (
    p_group_id, auth.uid(), left(trim(p_prompt), 2000),
    left(coalesce(p_tool_name, 'clarify'), 100),
    coalesce(p_result, '{}'::jsonb),
    now()
  )
  returning id into new_id;
  return new_id;
end;
$$;

revoke all on function public.log_ai_command(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.log_ai_command(uuid, text, text, jsonb) to authenticated;

alter table public.users
  alter column phone drop not null;

create or replace function public.bootstrap_user_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.users (id, full_name, email, phone)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 'BinaLink member'),
    new.email,
    nullif(trim(new.phone), '')
  )
  on conflict (id) do update
  set email = excluded.email, phone = excluded.phone;

  return new;
end;
$$;

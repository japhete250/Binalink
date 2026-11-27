begin;

insert into auth.users (
  id, aud, role, phone, phone_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('00000000-0000-4000-8000-000000000101', 'authenticated', 'authenticated', '+250788000101', now(), '{"provider":"phone","providers":["phone"]}', '{"full_name":"Aline Mukamana"}', now(), now()),
  ('00000000-0000-4000-8000-000000000102', 'authenticated', 'authenticated', '+250788000102', now(), '{"provider":"phone","providers":["phone"]}', '{"full_name":"Jean Claude Niyonsaba"}', now(), now()),
  ('00000000-0000-4000-8000-000000000103', 'authenticated', 'authenticated', '+250788000103', now(), '{"provider":"phone","providers":["phone"]}', '{"full_name":"Chantal Uwase"}', now(), now()),
  ('00000000-0000-4000-8000-000000000104', 'authenticated', 'authenticated', '+250788000104', now(), '{"provider":"phone","providers":["phone"]}', '{"full_name":"Emmanuel Habimana"}', now(), now()),
  ('00000000-0000-4000-8000-000000000105', 'authenticated', 'authenticated', '+250788000105', now(), '{"provider":"phone","providers":["phone"]}', '{"full_name":"Diane Ingabire"}', now(), now())
on conflict (id) do nothing;

insert into public.savings_groups (
  id, name, description, group_type, contribution_amount, currency, contribution_frequency,
  start_date, status, created_by
)
values
  ('10000000-0000-4000-8000-000000000001', 'Twiteze Imbere', 'A neighborhood savings circle growing small monthly contributions into shared opportunity.', 'BOTH', 10000.00, 'RWF', 'MONTHLY', date_trunc('month', current_date)::date, 'ACTIVE', '00000000-0000-4000-8000-000000000101'),
  ('10000000-0000-4000-8000-000000000002', 'Abahuzabikorwa', 'A cooperative savings group focused on steady saving and fair access to small loans.', 'SAVINGS_LOANS', 15000.00, 'RWF', 'MONTHLY', date_trunc('month', current_date)::date, 'ACTIVE', '00000000-0000-4000-8000-000000000102')
on conflict (id) do nothing;

insert into public.group_settings (group_id, late_fee_amount, grace_period_days, max_loan_multiple, default_interest_rate, payout_order_rule, other_rules)
values
  ('10000000-0000-4000-8000-000000000001', 500.00, 5, 2.0000, 0.0000, 'leader_scheduled', '{"meeting_day":"Saturday","meeting_frequency":"monthly"}'),
  ('10000000-0000-4000-8000-000000000002', 0.00, 7, 3.0000, 2.5000, 'leader_scheduled', '{"meeting_day":"Sunday","meeting_frequency":"monthly"}')
on conflict (group_id) do nothing;

insert into public.group_members (id, user_id, group_id, role, status, joined_at)
values
  ('20000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', '10000000-0000-4000-8000-000000000001', 'GROUP_LEADER', 'ACTIVE', now()),
  ('20000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000102', '10000000-0000-4000-8000-000000000001', 'MEMBER', 'ACTIVE', now()),
  ('20000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000103', '10000000-0000-4000-8000-000000000001', 'MEMBER', 'ACTIVE', now()),
  ('20000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000104', '10000000-0000-4000-8000-000000000001', 'MEMBER', 'ACTIVE', now()),
  ('20000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000102', '10000000-0000-4000-8000-000000000002', 'GROUP_LEADER', 'ACTIVE', now()),
  ('20000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000103', '10000000-0000-4000-8000-000000000002', 'MEMBER', 'ACTIVE', now()),
  ('20000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000105', '10000000-0000-4000-8000-000000000002', 'MEMBER', 'ACTIVE', now())
on conflict (user_id, group_id) do nothing;

insert into public.savings_cycles (id, group_id, name, start_date, end_date, status)
values
  ('30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Ukwezi kwa none', date_trunc('month', current_date)::date, (date_trunc('month', current_date) + interval '1 month' - interval '1 day')::date, 'ACTIVE'),
  ('30000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'Ukwezi kwa none', date_trunc('month', current_date)::date, (date_trunc('month', current_date) + interval '1 month' - interval '1 day')::date, 'ACTIVE')
on conflict (id) do nothing;

insert into public.contributions (id, user_id, cycle_id, amount, currency, status, payment_ref, due_date, paid_at, submitted_at)
values
  ('40000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', '30000000-0000-4000-8000-000000000001', 10000.00, 'RWF', 'PENDING', 'seed-twiteze-aline-001', current_date, null, null),
  ('40000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000102', '30000000-0000-4000-8000-000000000001', 10000.00, 'RWF', 'PENDING', 'seed-twiteze-jean-001', current_date, null, null),
  ('40000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000103', '30000000-0000-4000-8000-000000000001', 10000.00, 'RWF', 'PENDING', 'seed-twiteze-chantal-001', current_date + 3, null, now()),
  ('40000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000102', '30000000-0000-4000-8000-000000000002', 15000.00, 'RWF', 'PENDING', 'seed-abahuzabikorwa-jean-001', current_date, null, null),
  ('40000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000104', '30000000-0000-4000-8000-000000000001', 10000.00, 'RWF', 'PENDING', null, current_date - 2, null, null),
  ('40000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000103', '30000000-0000-4000-8000-000000000002', 15000.00, 'RWF', 'PENDING', null, current_date, null, null),
  ('40000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000105', '30000000-0000-4000-8000-000000000002', 15000.00, 'RWF', 'PENDING', null, current_date, null, null)
on conflict (id) do nothing;

insert into public.transactions (id, user_id, group_id, type, amount, currency, status, reference, description, completed_at)
values
  ('50000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', '10000000-0000-4000-8000-000000000001', 'CONTRIBUTION', 10000.00, 'RWF', 'COMPLETED', 'seed-tx-twiteze-aline-001', 'Confirmed monthly contribution', now()),
  ('50000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000102', '10000000-0000-4000-8000-000000000001', 'CONTRIBUTION', 10000.00, 'RWF', 'COMPLETED', 'seed-tx-twiteze-jean-001', 'Confirmed monthly contribution', now()),
  ('50000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000102', '10000000-0000-4000-8000-000000000002', 'CONTRIBUTION', 15000.00, 'RWF', 'COMPLETED', 'seed-tx-abahuzabikorwa-jean-001', 'Confirmed monthly contribution', now())
on conflict (id) do nothing;

insert into public.ledger_entries (id, transaction_id, account_code, debit, credit)
values
  ('60000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', 'GROUP_CASH:10000000-0000-4000-8000-000000000001', 10000.00, 0),
  ('60000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000001', 'MEMBER_SAVINGS:00000000-0000-4000-8000-000000000101', 0, 10000.00),
  ('60000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000002', 'GROUP_CASH:10000000-0000-4000-8000-000000000001', 10000.00, 0),
  ('60000000-0000-4000-8000-000000000004', '50000000-0000-4000-8000-000000000002', 'MEMBER_SAVINGS:00000000-0000-4000-8000-000000000102', 0, 10000.00),
  ('60000000-0000-4000-8000-000000000005', '50000000-0000-4000-8000-000000000003', 'GROUP_CASH:10000000-0000-4000-8000-000000000002', 15000.00, 0),
  ('60000000-0000-4000-8000-000000000006', '50000000-0000-4000-8000-000000000003', 'MEMBER_SAVINGS:00000000-0000-4000-8000-000000000102', 0, 15000.00)
on conflict (id) do nothing;

update public.contributions
set status = 'CONFIRMED', submitted_at = now(), paid_at = now(), transaction_id = '50000000-0000-4000-8000-000000000001'
where id = '40000000-0000-4000-8000-000000000001' and status = 'PENDING';
update public.contributions
set status = 'CONFIRMED', submitted_at = now(), paid_at = now(), transaction_id = '50000000-0000-4000-8000-000000000002'
where id = '40000000-0000-4000-8000-000000000002' and status = 'PENDING';
update public.contributions
set status = 'CONFIRMED', submitted_at = now(), paid_at = now(), transaction_id = '50000000-0000-4000-8000-000000000003'
where id = '40000000-0000-4000-8000-000000000004' and status = 'PENDING';

insert into public.payouts (id, group_id, recipient_id, amount, currency, scheduled_at, status)
values
  ('70000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000103', 30000.00, 'RWF', date_trunc('month', current_date) + interval '1 month 6 days', 'SCHEDULED')
on conflict (id) do nothing;

insert into public.notifications (id, user_id, title, message)
values
  ('80000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'Umusanzu wemejwe', 'Umusanzu wawe wa RWF 10,000 muri Twiteze Imbere wemejwe.'),
  ('80000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000103', 'Umusanzu utegereje', 'Umusanzu wa RWF 10,000 utegereje kwemezwa.')
on conflict (id) do nothing;

commit;
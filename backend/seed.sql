-- Seed LATM owner after the Auth user exists.
-- Usage (from NAS):
--   1) Create auth user for owner email (invite-user edge fn or Auth admin API)
--   2) psql ... -c "\i seed.sql" with :owner_id and :owner_email substituted

begin;

insert into latm.biz_settings (id, online_pay, booking_url, pay_note)
values (1, false, '', 'Card or bank transfer. Payments go to our Bluevine business account.')
on conflict (id) do update set updated_at = now();

insert into latm.chat_channels (id, name, topic, members, created_by)
values ('ch-general', 'general', 'Everything the whole team should see', null, 'seed')
on conflict (id) do nothing;

-- Owner profile is created by invite-user / register flows after Auth user exists.
-- insert into latm.profiles (id, email, full_name, role, permissions)
-- values ('<auth-user-uuid>', '<owner-email>', 'Owner', 'owner', '{}'::jsonb);

commit;

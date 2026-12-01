-- Look At This Media portal schema v3
-- Lives in schema "latm" so it does not collide with Denizen public tables.
-- Expose via PGRST_DB_SCHEMAS=...,latm and supabase-js db.schema = 'latm'.

begin;

create schema if not exists latm;
grant usage on schema latm to anon, authenticated, service_role, authenticator;
alter default privileges in schema latm grant all on tables to anon, authenticated, service_role;
alter default privileges in schema latm grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema latm grant execute on functions to anon, authenticated, service_role;

create table if not exists latm.schema_meta (
  id int primary key default 1 check (id = 1),
  version int not null default 3,
  updated_at timestamptz not null default now()
);
insert into latm.schema_meta (id, version) values (1, 3)
  on conflict (id) do update set version = excluded.version, updated_at = now();

create table if not exists latm.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  role text not null check (role in ('owner', 'team', 'client')),
  client_id text,
  active boolean not null default true,
  permissions jsonb not null default '{}'::jsonb,
  notify jsonb not null default '{"digest":true,"urgent":true,"updates":true}'::jsonb,
  cal_token text,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists profiles_role_idx on latm.profiles (role);
create index if not exists profiles_client_idx on latm.profiles (client_id);

create table if not exists latm.clients (
  id text primary key,
  name text not null,
  contact_name text not null default '',
  email text not null default '',
  phone text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists latm.inquiries (
  id text primary key,
  created_at timestamptz not null default now(),
  name text not null,
  email text not null,
  company text not null default '',
  services text not null default '',
  nonprofit text not null default 'No',
  event_date date,
  timeframe text not null default '',
  message text not null default '',
  sent_from text not null default '',
  first_page text not null default '',
  referrer text not null default '',
  utm_source text not null default '',
  utm_medium text not null default '',
  utm_campaign text not null default '',
  status text not null default 'new',
  in_crm boolean not null default false
);

create table if not exists latm.projects (
  id text primary key,
  client_id text references latm.clients(id) on delete set null,
  title text not null,
  service text not null default '',
  stage text not null default 'booked',
  shoot_date date,
  location text not null default '',
  due_date date,
  value numeric not null default 0,
  stage_changed_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists latm.project_steps (
  id text primary key,
  project_id text not null references latm.projects(id) on delete cascade,
  client_id text,
  title text not null,
  due date,
  status text not null default 'todo',
  sort int not null default 0,
  assignee_id uuid,
  type text not null default 'Admin',
  priority text not null default 'medium',
  checklist jsonb not null default '[]'::jsonb,
  blocked_reason text not null default '',
  stage_changed_at timestamptz
);

create table if not exists latm.deliverables (
  id text primary key,
  project_id text references latm.projects(id) on delete cascade,
  client_id text references latm.clients(id) on delete cascade,
  title text not null,
  kind text not null default 'File',
  url text not null default '',
  video_url text not null default '',
  version int not null default 1,
  delivered_at date,
  status text not null default 'ready',
  client_feedback text not null default ''
);

create table if not exists latm.invoices (
  id text primary key,
  client_id text references latm.clients(id) on delete cascade,
  project_id text references latm.projects(id) on delete set null,
  number text not null,
  amount numeric not null default 0,
  status text not null default 'draft',
  issued_on date,
  due_on date,
  paid_on date,
  pay_url text not null default '',
  kind text not null default 'invoice',
  reminders jsonb not null default '[]'::jsonb,
  paid_via text not null default '',
  stripe_session_id text
);
create unique index if not exists invoices_number_uidx on latm.invoices (number);

create table if not exists latm.requests (
  id text primary key,
  client_id text references latm.clients(id) on delete cascade,
  project_id text references latm.projects(id) on delete set null,
  kind text not null default 'message',
  body text not null,
  status text not null default 'open',
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists latm.request_replies (
  id text primary key,
  request_id text not null references latm.requests(id) on delete cascade,
  client_id text references latm.clients(id) on delete cascade,
  body text not null,
  from_client boolean not null default false,
  author_id text,
  author_name text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists latm.content_posts (
  id text primary key,
  client_id text references latm.clients(id) on delete cascade,
  project_id text,
  platform text not null default '',
  publish_on date,
  publish_time text not null default '',
  caption text not null default '',
  body text not null default '',
  status text not null default 'draft',
  media_url text not null default ''
);

create table if not exists latm.review_comments (
  id text primary key,
  deliverable_id text not null references latm.deliverables(id) on delete cascade,
  client_id text references latm.clients(id) on delete cascade,
  version int not null default 1,
  t numeric,
  body text not null,
  author_id text,
  author_name text not null default '',
  from_client boolean not null default true,
  resolved boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists latm.notifications (
  id text primary key,
  user_id uuid not null references latm.profiles(id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null default '',
  link text not null default '',
  urgent boolean not null default false,
  read boolean not null default false,
  emailed boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists latm.proposals (
  id text primary key,
  number text not null,
  client_id text,
  inquiry_id text,
  contact_name text not null default '',
  contact_email text not null default '',
  company text not null default '',
  title text not null default '',
  service text not null default '',
  items jsonb not null default '[]'::jsonb,
  amount numeric not null default 0,
  deposit_pct numeric not null default 50,
  terms text not null default '',
  notes text not null default '',
  status text not null default 'draft',
  token text unique,
  signed_name text,
  signed_at timestamptz,
  signature text,
  project_id text,
  deposit_invoice_id text,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists latm.biz_settings (
  id int primary key default 1 check (id = 1),
  default_pay_url text not null default '',
  pay_note text not null default '',
  online_pay boolean not null default false,
  reminders_on boolean not null default false,
  reminder_days int[] not null default array[3,7,14],
  deposit_pct numeric not null default 50,
  terms text not null default '',
  booking_url text not null default '',
  updated_at timestamptz not null default now()
);
insert into latm.biz_settings (id, pay_note, terms)
values (
  1,
  'Card or bank transfer. Payments go to our Bluevine business account.',
  'A deposit books your date and is not refundable within 14 days of the shoot. The balance is due on delivery. One round of revisions is included.'
) on conflict (id) do nothing;

create table if not exists latm.addons (
  id text primary key,
  label text not null,
  description text not null default '',
  amount numeric not null default 0,
  active boolean not null default true,
  sort int not null default 0
);
insert into latm.addons (id, label, description, amount, sort) values
  ('ao-extra-hour', 'Extra coverage hour', 'Add one hour on shoot day', 150, 1),
  ('ao-reel', 'Vertical reel', '15–30s social cut from your shoot', 250, 2),
  ('ao-rush', 'Rush delivery', 'Files in half the usual time', 300, 3)
on conflict (id) do nothing;

create table if not exists latm.crm_store (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists latm.crm_records (
  id text primary key,
  key text not null,
  pos int not null default 0,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists crm_records_key_idx on latm.crm_records (key, pos);

create table if not exists latm.crm_email_log (
  id text primary key,
  user_id uuid,
  gmail_id text,
  direction text not null default 'out',
  contact_email text not null default '',
  contact_name text not null default '',
  subject text not null default '',
  snippet text not null default '',
  sent_at timestamptz not null default now()
);

create table if not exists latm.planner_items (
  id text primary key,
  user_id uuid not null,
  title text not null,
  date date,
  done boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists latm.planner_notes (
  id text primary key,
  from_id uuid,
  to_id uuid,
  body text not null,
  related text not null default '',
  read boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists latm.studio_events (
  id text primary key,
  kind text not null default 'meeting',
  title text not null,
  date date,
  time text,
  repeat text,
  done boolean not null default false,
  notes text not null default '',
  meeting_url text not null default '',
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists latm.internal_notes (
  id text primary key,
  project_id text,
  body text not null,
  author_id text,
  created_at timestamptz not null default now()
);

create table if not exists latm.drive_links (
  id text primary key,
  project_id text references latm.projects(id) on delete cascade,
  slot text not null default 'root',
  url text not null,
  label text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists latm.shoots (
  id text primary key,
  project_id text references latm.projects(id) on delete cascade,
  title text not null default '',
  date date,
  call_time text not null default '',
  wrap_time text not null default '',
  location text not null default '',
  address text not null default '',
  parking text not null default '',
  notes text not null default '',
  status text not null default 'planned'
);

create table if not exists latm.gear (
  id text primary key,
  name text not null,
  category text not null default 'Other',
  serial text not null default '',
  status text not null default 'available',
  note text not null default ''
);

create table if not exists latm.gear_bookings (
  id text primary key,
  gear_id text references latm.gear(id) on delete cascade,
  shoot_id text,
  date_from date,
  date_to date,
  packed boolean not null default false,
  returned boolean not null default false
);

create table if not exists latm.crew_members (
  id text primary key,
  name text not null,
  role text not null default '',
  email text not null default '',
  phone text not null default '',
  user_id uuid,
  active boolean not null default true
);

create table if not exists latm.crew_rates (
  crew_id text primary key references latm.crew_members(id) on delete cascade,
  day_rate numeric not null default 0,
  half_rate numeric not null default 0,
  notes text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists latm.availability (
  id text primary key,
  crew_id text references latm.crew_members(id) on delete cascade,
  date date not null,
  status text not null default 'available',
  note text not null default '',
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists latm.chat_channels (
  id text primary key,
  name text not null,
  topic text not null default '',
  members jsonb,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists latm.chat_messages (
  id text primary key,
  channel_id text not null references latm.chat_channels(id) on delete cascade,
  user_id uuid,
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists latm.task_templates (
  id text primary key,
  name text not null,
  title text not null,
  type text not null default 'Admin',
  priority text not null default 'medium',
  checklist jsonb not null default '[]'::jsonb,
  notes text not null default '',
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists latm.task_comments (
  id text primary key,
  task_id text not null,
  user_id uuid,
  body text not null,
  created_at timestamptz not null default now()
);

create table if not exists latm.task_activity (
  id text primary key,
  task_id text not null,
  user_id uuid,
  text text not null,
  created_at timestamptz not null default now()
);

create table if not exists latm.expenses (
  id text primary key,
  project_id text,
  date date,
  label text not null,
  category text not null default 'Other',
  amount numeric not null default 0,
  created_by text,
  created_at timestamptz not null default now()
);

create table if not exists latm.payout_jobs (
  id text primary key,
  project_id text,
  date date,
  client text not null default '',
  revenue numeric not null default 0,
  crew numeric not null default 0,
  paid boolean not null default false,
  paid_at timestamptz,
  payload jsonb not null default '{}'::jsonb
);

create table if not exists latm.payout_config (
  id int primary key default 1 check (id = 1),
  value jsonb not null default '{}'::jsonb
);

create table if not exists latm.payout_settings (
  id int primary key default 1 check (id = 1),
  value jsonb not null default '{}'::jsonb
);

create table if not exists latm.ai_config (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default false,
  provider text not null default 'anthropic',
  model text not null default '',
  base_url text not null default '',
  features jsonb not null default '{}'::jsonb,
  key_set boolean not null default false
);
insert into latm.ai_config (id) values (1) on conflict do nothing;

create table if not exists latm.ai_insights (
  id text primary key,
  kind text not null,
  title text not null,
  body text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists latm.ai_log (
  id text primary key,
  user_id uuid,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists latm.nexus_devices (
  id text primary key,
  name text not null,
  person text not null default '',
  machine text not null default '',
  os text not null default '',
  version text not null default '',
  is_studio boolean not null default false,
  info jsonb not null default '{}'::jsonb,
  last_error text not null default '',
  created_at timestamptz not null default now(),
  last_seen timestamptz,
  revoked_at timestamptz
);

create table if not exists latm.nexus_projects (
  id text primary key,
  portal_project_id text,
  name text not null,
  client text not null default '',
  title text not null default '',
  date date,
  due date,
  status text not null default 'active',
  template_name text not null default '',
  created_by text,
  created timestamptz,
  team jsonb not null default '[]'::jsonb,
  checklist jsonb not null default '[]'::jsonb,
  where_short text not null default '',
  here_on text not null default '',
  deliveries jsonb not null default '[]'::jsonb
);

create table if not exists latm.nexus_checkouts (
  id text primary key,
  key text,
  name text not null default '',
  editor text not null default '',
  where_short text not null default '',
  is_out boolean not null default false,
  who text not null default '',
  machine text not null default '',
  since timestamptz,
  clash text not null default '',
  history jsonb not null default '[]'::jsonb,
  updated_at timestamptz,
  device_id text
);

create table if not exists latm.nexus_drives (
  id text primary key,
  name text not null,
  mounted boolean not null default false,
  on_computer text not null default '',
  holder text not null default '',
  note text not null default '',
  free_bytes numeric,
  total_bytes numeric,
  seen timestamptz,
  updated_at timestamptz,
  device_id text
);

create table if not exists latm.nexus_health (
  id text primary key,
  device_id text,
  ok boolean not null default true,
  detail text not null default '',
  seen timestamptz not null default now()
);

create table if not exists latm.nexus_commands (
  id text primary key,
  kind text not null,
  portal_project_id text,
  args jsonb not null default '{}'::jsonb,
  status text not null default 'queued',
  result jsonb,
  error text not null default '',
  created_at timestamptz not null default now(),
  picked_at timestamptz,
  done_at timestamptz,
  picked_by text
);

create table if not exists latm.account_requests (
  id text primary key,
  created_at timestamptz not null default now(),
  name text not null,
  email text not null,
  company text not null default '',
  message text not null default '',
  status text not null default 'pending',
  client_id text,
  profile_id uuid
);

-- ---------- helpers / RLS ----------
create or replace function latm.uid() returns uuid language sql stable as $$
  select auth.uid()
$$;

create or replace function latm.me() returns latm.profiles language sql stable security definer set search_path = latm, public as $$
  select * from latm.profiles where id = auth.uid()
$$;

create or replace function latm.perm_level(area text) returns text language plpgsql stable security definer set search_path = latm, public as $$
declare p latm.profiles; v text;
begin
  select * into p from latm.profiles where id = auth.uid();
  if p is null or p.active is false then return 'none'; end if;
  if p.role = 'owner' then return 'edit'; end if;
  if p.role = 'client' then
    v := coalesce(p.permissions->>area, case area
      when 'projects' then 'view' when 'deliveries' then 'edit' when 'invoices' then 'view'
      when 'messages' then 'edit' when 'content' then 'edit' else 'none' end);
    return v;
  end if;
  v := coalesce(p.permissions->>area, case area
    when 'payouts' then 'none' when 'ai' then 'view' else 'edit' end);
  return v;
end;
$$;

create or replace function latm.can(area text, need text default 'view') returns boolean
language plpgsql stable security definer set search_path = latm, public as $$
declare lvl text := latm.perm_level(area);
begin
  if need = 'none' then return true; end if;
  if lvl = 'edit' then return true; end if;
  if need = 'view' and lvl = 'view' then return true; end if;
  return false;
end;
$$;

create or replace function latm.is_staff() returns boolean language sql stable security definer set search_path = latm, public as $$
  select exists(select 1 from latm.profiles where id = auth.uid() and active and role in ('owner','team'))
$$;

create or replace function latm.my_client_id() returns text language sql stable security definer set search_path = latm, public as $$
  select client_id from latm.profiles where id = auth.uid()
$$;

alter table latm.profiles enable row level security;
alter table latm.clients enable row level security;
alter table latm.inquiries enable row level security;
alter table latm.projects enable row level security;
alter table latm.project_steps enable row level security;
alter table latm.deliverables enable row level security;
alter table latm.invoices enable row level security;
alter table latm.requests enable row level security;
alter table latm.request_replies enable row level security;
alter table latm.content_posts enable row level security;
alter table latm.review_comments enable row level security;
alter table latm.notifications enable row level security;
alter table latm.proposals enable row level security;
alter table latm.biz_settings enable row level security;
alter table latm.addons enable row level security;
alter table latm.crm_store enable row level security;
alter table latm.crm_records enable row level security;
alter table latm.crm_email_log enable row level security;
alter table latm.planner_items enable row level security;
alter table latm.planner_notes enable row level security;
alter table latm.studio_events enable row level security;
alter table latm.chat_channels enable row level security;
alter table latm.chat_messages enable row level security;
alter table latm.account_requests enable row level security;

-- Drop old policies if re-run
do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies where schemaname='latm' loop
    execute format('drop policy if exists %I on latm.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy profiles_select on latm.profiles for select using (
  id = auth.uid() or latm.is_staff()
);
create policy profiles_update_self on latm.profiles for update using (
  id = auth.uid() or (select role from latm.profiles where id = auth.uid()) = 'owner'
);
create policy profiles_staff_all on latm.profiles for all using (
  (select role from latm.profiles where id = auth.uid()) = 'owner'
) with check ((select role from latm.profiles where id = auth.uid()) = 'owner');

create policy clients_select on latm.clients for select using (
  latm.is_staff() or id = latm.my_client_id()
);
create policy clients_staff_write on latm.clients for all using (latm.can('clients','edit')) with check (latm.can('clients','edit'));

create policy inquiries_staff_select on latm.inquiries for select using (latm.can('leads','view'));
create policy inquiries_staff_write on latm.inquiries for update using (latm.can('leads','edit')) with check (latm.can('leads','edit'));
create policy inquiries_staff_delete on latm.inquiries for delete using (latm.can('leads','edit'));
-- Public marketing site can file an inquiry (honeypot / rate-limit are enforced at nginx + n8n).
create policy inquiries_insert on latm.inquiries for insert with check (true);

create policy projects_select on latm.projects for select using (
  latm.is_staff() or client_id = latm.my_client_id()
);
create policy projects_staff_write on latm.projects for all using (latm.can('projects','edit')) with check (latm.can('projects','edit'));

create policy steps_select on latm.project_steps for select using (
  latm.is_staff() or client_id = latm.my_client_id()
);
create policy steps_staff_write on latm.project_steps for all using (latm.can('projects','edit') or assignee_id = auth.uid()) with check (latm.can('projects','edit') or assignee_id = auth.uid());

create policy deliverables_select on latm.deliverables for select using (
  latm.is_staff() or client_id = latm.my_client_id()
);
create policy deliverables_staff_write on latm.deliverables for all using (latm.can('deliveries','edit')) with check (latm.can('deliveries','edit'));
create policy deliverables_client_feedback on latm.deliverables for update using (
  client_id = latm.my_client_id() and latm.can('deliveries','edit')
);

create policy invoices_select on latm.invoices for select using (
  latm.is_staff() or client_id = latm.my_client_id()
);
create policy invoices_staff_write on latm.invoices for all using (latm.can('invoices','edit')) with check (latm.can('invoices','edit'));

create policy requests_select on latm.requests for select using (
  latm.is_staff() or client_id = latm.my_client_id()
);
create policy requests_insert on latm.requests for insert with check (
  (latm.is_staff() and latm.can('requests','edit'))
  or (client_id = latm.my_client_id() and latm.can('messages','edit'))
);
create policy requests_update on latm.requests for update using (
  latm.is_staff() or client_id = latm.my_client_id()
);

create policy replies_select on latm.request_replies for select using (
  latm.is_staff() or client_id = latm.my_client_id()
);
create policy replies_insert on latm.request_replies for insert with check (
  latm.is_staff() or client_id = latm.my_client_id()
);

create policy content_select on latm.content_posts for select using (
  latm.is_staff() or client_id = latm.my_client_id()
);
create policy content_write on latm.content_posts for all using (latm.can('projects','edit') or (client_id = latm.my_client_id() and latm.can('content','edit'))) with check (latm.can('projects','edit') or (client_id = latm.my_client_id() and latm.can('content','edit')));

create policy review_select on latm.review_comments for select using (
  latm.is_staff() or client_id = latm.my_client_id()
);
create policy review_insert on latm.review_comments for insert with check (
  latm.is_staff() or client_id = latm.my_client_id()
);

create policy notifications_own on latm.notifications for all using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy proposals_staff on latm.proposals for all using (latm.can('leads','view')) with check (latm.can('leads','edit'));
create policy proposals_public_token on latm.proposals for select using (token is not null);

create policy biz_settings_select on latm.biz_settings for select using (auth.uid() is not null);
create policy biz_settings_owner on latm.biz_settings for all using ((select role from latm.profiles where id = auth.uid()) = 'owner') with check ((select role from latm.profiles where id = auth.uid()) = 'owner');

create policy addons_select on latm.addons for select using (auth.uid() is not null);
create policy addons_owner on latm.addons for all using ((select role from latm.profiles where id = auth.uid()) = 'owner') with check ((select role from latm.profiles where id = auth.uid()) = 'owner');

create policy crm_store_staff on latm.crm_store for all using (latm.can('crm','view')) with check (latm.can('crm','edit'));
create policy crm_records_staff on latm.crm_records for all using (latm.can('crm','view')) with check (latm.can('crm','edit'));
create policy crm_email_staff on latm.crm_email_log for all using (latm.can('crm','view')) with check (latm.can('crm','edit'));

create policy planner_own on latm.planner_items for all using (user_id = auth.uid() or latm.is_staff()) with check (user_id = auth.uid() or latm.can('planner','edit'));
create policy planner_notes_own on latm.planner_notes for all using (from_id = auth.uid() or to_id = auth.uid() or latm.is_staff()) with check (from_id = auth.uid() or latm.is_staff());

create policy studio_events_staff on latm.studio_events for all using (latm.can('projects','view')) with check (latm.can('projects','edit'));
create policy chat_channels_staff on latm.chat_channels for all using (latm.can('chat','view')) with check (latm.can('chat','edit'));
create policy chat_messages_staff on latm.chat_messages for all using (latm.can('chat','view')) with check (latm.can('chat','edit'));

create policy account_requests_staff on latm.account_requests for all using (latm.is_staff()) with check (latm.is_staff());
create policy account_requests_insert_anon on latm.account_requests for insert with check (true);

-- Staff-only tables: enable RLS + staff policies for remaining ops tables
do $$ declare t text;
begin
  foreach t in array array['internal_notes','drive_links','shoots','gear','gear_bookings','crew_members','crew_rates','availability','task_templates','task_comments','task_activity','expenses','payout_jobs','payout_config','payout_settings','ai_config','ai_insights','ai_log','nexus_devices','nexus_projects','nexus_checkouts','nexus_drives','nexus_health','nexus_commands']
  loop
    execute format('alter table latm.%I enable row level security', t);
    execute format('drop policy if exists %I_staff on latm.%I', t||'_staff', t);
    execute format('create policy %I on latm.%I for all using (latm.is_staff()) with check (latm.is_staff())', t||'_staff', t);
  end loop;
end $$;

-- ---------- RPCs expected by portal.js ----------
create or replace function latm.schema_version() returns int language sql stable security definer set search_path = latm as $$
  select version from latm.schema_meta where id = 1
$$;
grant execute on function latm.schema_version() to anon, authenticated, service_role;

-- Bridge: portal calls rpc without schema qualifier; expose wrappers in public
create or replace function public.schema_version() returns int language sql stable security definer set search_path = latm as $$
  select latm.schema_version()
$$;
grant execute on function public.schema_version() to anon, authenticated, service_role;

create or replace function public.pay_info() returns jsonb language sql stable security definer set search_path = latm as $$
  select jsonb_build_object(
    'default_pay_url', coalesce(default_pay_url,''),
    'pay_note', coalesce(pay_note,''),
    'online_pay', coalesce(online_pay,false),
    'booking_url', coalesce(booking_url,'')
  ) from latm.biz_settings where id = 1
$$;
grant execute on function public.pay_info() to authenticated, anon, service_role;

create or replace function public.next_invoice_number() returns text language plpgsql security definer set search_path = latm as $$
declare n int;
begin
  select coalesce(max(nullif(regexp_replace(number, '\D', '', 'g'), '')::int), 1000) + 1 into n from latm.invoices;
  return 'LATM-' || n::text;
end;
$$;
grant execute on function public.next_invoice_number() to authenticated, service_role;

create or replace function public.set_notify(p jsonb) returns void language plpgsql security definer set search_path = latm as $$
begin
  update latm.profiles set notify = coalesce(notify,'{}'::jsonb) || coalesce(p,'{}'::jsonb) where id = auth.uid();
end;
$$;
grant execute on function public.set_notify(jsonb) to authenticated;

create or replace function public.set_client_updates(on_off boolean) returns void language plpgsql security definer set search_path = latm as $$
begin
  update latm.profiles set notify = coalesce(notify,'{}'::jsonb) || jsonb_build_object('updates', on_off) where id = auth.uid();
end;
$$;
grant execute on function public.set_client_updates(boolean) to authenticated;

create or replace function public.mark_seen() returns void language plpgsql security definer set search_path = latm as $$
begin
  update latm.profiles set last_seen_at = now() where id = auth.uid();
end;
$$;
grant execute on function public.mark_seen() to authenticated;

create or replace function public.client_delivery_status() returns jsonb language sql stable security definer set search_path = latm as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id, 'project_id', d.project_id, 'title', d.title, 'status', d.status, 'delivered_at', d.delivered_at
  )), '[]'::jsonb)
  from latm.deliverables d
  where d.client_id = latm.my_client_id()
$$;
grant execute on function public.client_delivery_status() to authenticated;

create or replace function public.client_shoots() returns jsonb language sql stable security definer set search_path = latm as $$
  select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb)
  from latm.shoots s
  join latm.projects p on p.id = s.project_id
  where p.client_id = latm.my_client_id()
$$;
grant execute on function public.client_shoots() to authenticated;

create or replace function public.get_proposal(p_token text) returns jsonb language sql stable security definer set search_path = latm as $$
  select to_jsonb(p) from latm.proposals p where p.token = p_token limit 1
$$;
grant execute on function public.get_proposal(text) to anon, authenticated, service_role;

create or replace function public.sign_proposal(p_token text, p_name text, p_signature text) returns jsonb
language plpgsql security definer set search_path = latm as $$
declare pr latm.proposals;
declare inv_id text;
declare inv_no text;
begin
  select * into pr from latm.proposals where token = p_token for update;
  if pr.id is null then raise exception 'Proposal not found'; end if;
  if pr.status is distinct from 'sent' then raise exception 'This proposal is not open for signing'; end if;
  update latm.proposals set status = 'signed', signed_name = p_name, signed_at = now(), signature = p_signature
    where id = pr.id returning * into pr;
  inv_id := 'inv_' || substr(md5(random()::text || clock_timestamp()::text), 1, 12);
  inv_no := public.next_invoice_number();
  insert into latm.invoices(id, client_id, project_id, number, amount, status, issued_on, due_on, kind)
  values (
    inv_id, pr.client_id, pr.project_id, inv_no,
    round(pr.amount * coalesce(pr.deposit_pct,50) / 100.0, 2),
    'sent', current_date, current_date + 14, 'deposit'
  );
  update latm.proposals set deposit_invoice_id = inv_id where id = pr.id;
  return to_jsonb(pr) || jsonb_build_object('deposit_invoice_id', inv_id);
end;
$$;
grant execute on function public.sign_proposal(text, text, text) to anon, authenticated, service_role;

create or replace function public.review_deliverable(p_id text, p_status text, p_feedback text default '')
returns void language plpgsql security definer set search_path = latm as $$
begin
  update latm.deliverables
    set status = p_status, client_feedback = coalesce(p_feedback, client_feedback)
  where id = p_id and (client_id = latm.my_client_id() or latm.is_staff());
end;
$$;
grant execute on function public.review_deliverable(text, text, text) to authenticated;

create or replace function public.add_review_comment(p jsonb) returns jsonb
language plpgsql security definer set search_path = latm as $$
declare id text := coalesce(p->>'id', 'rc_' || substr(md5(random()::text),1,12));
begin
  insert into latm.review_comments(id, deliverable_id, client_id, version, t, body, author_id, author_name, from_client)
  values (
    id, p->>'deliverable_id', coalesce(p->>'client_id', latm.my_client_id()),
    coalesce((p->>'version')::int, 1), nullif(p->>'t','')::numeric, p->>'body',
    coalesce(p->>'author_id', auth.uid()::text), coalesce(p->>'author_name',''), coalesce((p->>'from_client')::boolean, true)
  );
  return jsonb_build_object('id', id);
end;
$$;
grant execute on function public.add_review_comment(jsonb) to authenticated;

create or replace function public.review_post(p_id text, p_status text) returns void
language plpgsql security definer set search_path = latm as $$
begin
  update latm.content_posts set status = p_status
  where id = p_id and (client_id = latm.my_client_id() or latm.is_staff());
end;
$$;
grant execute on function public.review_post(text, text) to authenticated;

create or replace function public.reply_request(p_request_id text, p_body text) returns jsonb
language plpgsql security definer set search_path = latm as $$
declare req latm.requests; rid text; me latm.profiles;
begin
  select * into req from latm.requests where id = p_request_id;
  select * into me from latm.profiles where id = auth.uid();
  rid := 'rr_' || substr(md5(random()::text || clock_timestamp()::text),1,12);
  insert into latm.request_replies(id, request_id, client_id, body, from_client, author_id, author_name)
  values (rid, p_request_id, req.client_id, p_body, me.role = 'client', me.id::text, me.full_name);
  return jsonb_build_object('id', rid);
end;
$$;
grant execute on function public.reply_request(text, text) to authenticated;

create or replace function public.gcal_status() returns jsonb language sql stable security definer as $$
  select jsonb_build_object('connected', false, 'email', null)
$$;
grant execute on function public.gcal_status() to authenticated;

create or replace function public.gmail_status() returns jsonb language sql stable security definer as $$
  select jsonb_build_object('connected', false, 'email', null)
$$;
grant execute on function public.gmail_status() to authenticated;

create or replace function public.ai_key_status() returns jsonb language sql stable security definer set search_path = latm as $$
  select jsonb_build_object('set', coalesce(key_set,false), 'enabled', coalesce(enabled,false)) from latm.ai_config where id = 1
$$;
grant execute on function public.ai_key_status() to authenticated;

create or replace function public.set_ai_key(p_key text) returns void language plpgsql security definer set search_path = latm as $$
begin
  if (select role from latm.profiles where id = auth.uid()) is distinct from 'owner' then
    raise exception 'Only the owner can set the AI key';
  end if;
  update latm.ai_config set key_set = (p_key is not null and length(p_key) > 0), enabled = (p_key is not null and length(p_key) > 0) where id = 1;
end;
$$;
grant execute on function public.set_ai_key(text) to authenticated;

create or replace function public.reset_cal_token() returns text language plpgsql security definer set search_path = latm as $$
declare t text := encode(gen_random_bytes(16), 'hex');
begin
  update latm.profiles set cal_token = t where id = auth.uid();
  return t;
end;
$$;
grant execute on function public.reset_cal_token() to authenticated;

create or replace function public.nexus_pair_code() returns text language plpgsql security definer as $$
begin
  return upper(substr(md5(random()::text),1,6));
end;
$$;
grant execute on function public.nexus_pair_code() to authenticated;

create or replace function public.nexus_device_update(p jsonb) returns void language plpgsql security definer set search_path = latm as $$
begin
  update latm.nexus_devices set last_seen = now(), info = coalesce(info,'{}'::jsonb) || coalesce(p,'{}'::jsonb)
  where id = p->>'id';
end;
$$;
grant execute on function public.nexus_device_update(jsonb) to authenticated, service_role;

create or replace function public.nexus_device_revoke(p_id text) returns void language plpgsql security definer set search_path = latm as $$
begin
  update latm.nexus_devices set revoked_at = now() where id = p_id;
end;
$$;
grant execute on function public.nexus_device_revoke(text) to authenticated;

create or replace function public.nexus_link_project(p jsonb) returns void language plpgsql security definer set search_path = latm as $$
begin
  update latm.nexus_projects set portal_project_id = p->>'portal_project_id' where id = p->>'id';
end;
$$;
grant execute on function public.nexus_link_project(jsonb) to authenticated;

-- ---------- notifications ----------
create or replace function latm.notify_staff(area text, kind text, title text, body text, link text, urgent boolean default false)
returns void language plpgsql security definer set search_path = latm as $$
declare u record;
begin
  for u in select id from latm.profiles where active and role in ('owner','team') and latm.can(area,'view')
  loop
    insert into latm.notifications(id, user_id, kind, title, body, link, urgent)
    values ('n_' || substr(md5(random()::text || clock_timestamp()::text),1,16), u.id, kind, title, body, coalesce(link,''), urgent);
  end loop;
end;
$$;

create or replace function latm.notify_client(p_client_id text, kind text, title text, body text, link text)
returns void language plpgsql security definer set search_path = latm as $$
declare u record;
begin
  for u in select id, notify from latm.profiles where active and role = 'client' and client_id = p_client_id
  loop
    if coalesce((u.notify->>'updates')::boolean, true) then
      insert into latm.notifications(id, user_id, kind, title, body, link)
      values ('n_' || substr(md5(random()::text || clock_timestamp()::text),1,16), u.id, kind, title, body, coalesce(link,''));
    end if;
  end loop;
end;
$$;

create or replace function latm.trg_deliverable_notify() returns trigger language plpgsql security definer set search_path = latm as $$
begin
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.status is distinct from old.status and new.status in ('ready','changes','approved')) then
    perform latm.notify_client(new.client_id, 'delivery', new.title || ' is ready', 'Open your portal to review.', '#deliveries');
  end if;
  return new;
end;
$$;
drop trigger if exists trg_deliverable_notify on latm.deliverables;
create trigger trg_deliverable_notify after insert or update on latm.deliverables
for each row execute function latm.trg_deliverable_notify();

create or replace function latm.trg_invoice_notify() returns trigger language plpgsql security definer set search_path = latm as $$
begin
  if new.status = 'sent' and (tg_op = 'INSERT' or old.status is distinct from 'sent') then
    perform latm.notify_client(new.client_id, 'invoice', 'Invoice ' || new.number || ' sent', 'Amount due: $' || new.amount::text, '#invoice/' || new.id);
  end if;
  return new;
end;
$$;
drop trigger if exists trg_invoice_notify on latm.invoices;
create trigger trg_invoice_notify after insert or update on latm.invoices
for each row execute function latm.trg_invoice_notify();

create or replace function latm.trg_reply_notify() returns trigger language plpgsql security definer set search_path = latm as $$
declare req latm.requests;
begin
  select * into req from latm.requests where id = new.request_id;
  if new.from_client then
    perform latm.notify_staff('requests', 'message', 'Client message', left(new.body, 120), 'team.html#requests');
  else
    perform latm.notify_client(req.client_id, 'message', 'New reply from the team', left(new.body, 120), '#messages/' || req.id);
  end if;
  return new;
end;
$$;
drop trigger if exists trg_reply_notify on latm.request_replies;
create trigger trg_reply_notify after insert on latm.request_replies
for each row execute function latm.trg_reply_notify();

create or replace function latm.trg_inquiry_notify() returns trigger language plpgsql security definer set search_path = latm as $$
begin
  perform latm.notify_staff('leads', 'lead', 'New website inquiry', new.name || ' · ' || new.services, 'team.html#leads', true);
  return new;
end;
$$;
drop trigger if exists trg_inquiry_notify on latm.inquiries;
create trigger trg_inquiry_notify after insert on latm.inquiries
for each row execute function latm.trg_inquiry_notify();

-- Realtime
do $$ begin
  alter publication supabase_realtime add table latm.notifications;
exception when duplicate_object then null; when undefined_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table latm.chat_messages;
exception when duplicate_object then null; when undefined_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table latm.requests;
exception when duplicate_object then null; when undefined_object then null; end $$;

grant select, insert, update, delete on all tables in schema latm to anon, authenticated, service_role;
grant usage, select on all sequences in schema latm to anon, authenticated, service_role;

commit;

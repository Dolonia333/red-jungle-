-- Fix infinite recursion in latm.profiles policies.
begin;

create or replace function latm.current_role() returns text
language sql stable security definer
set search_path = latm
set row_security = off
as $$
  select role from latm.profiles where id = auth.uid() and active is not false
$$;

create or replace function latm.current_client_id() returns text
language sql stable security definer
set search_path = latm
set row_security = off
as $$
  select client_id from latm.profiles where id = auth.uid()
$$;

create or replace function latm.is_staff() returns boolean
language sql stable security definer
set search_path = latm
set row_security = off
as $$
  select exists(
    select 1 from latm.profiles
    where id = auth.uid() and active is not false and role in ('owner','team')
  )
$$;

create or replace function latm.my_client_id() returns text
language sql stable security definer
set search_path = latm
set row_security = off
as $$
  select latm.current_client_id()
$$;

create or replace function latm.perm_level(area text) returns text
language plpgsql stable security definer
set search_path = latm
set row_security = off
as $$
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
language plpgsql stable security definer
set search_path = latm
set row_security = off
as $$
declare lvl text := latm.perm_level(area);
begin
  if need = 'none' then return true; end if;
  if lvl = 'edit' then return true; end if;
  if need = 'view' and lvl = 'view' then return true; end if;
  return false;
end;
$$;

drop policy if exists profiles_select on latm.profiles;
drop policy if exists profiles_update_self on latm.profiles;
drop policy if exists profiles_staff_all on latm.profiles;

create policy profiles_select on latm.profiles for select using (
  id = auth.uid() or latm.is_staff()
);
create policy profiles_update_self on latm.profiles for update using (
  id = auth.uid() or latm.current_role() = 'owner'
);
create policy profiles_owner_all on latm.profiles for all using (
  latm.current_role() = 'owner'
) with check (
  latm.current_role() = 'owner'
);

-- Replace owner checks that re-query profiles
drop policy if exists biz_settings_owner on latm.biz_settings;
create policy biz_settings_owner on latm.biz_settings for all
  using (latm.current_role() = 'owner') with check (latm.current_role() = 'owner');

drop policy if exists addons_owner on latm.addons;
create policy addons_owner on latm.addons for all
  using (latm.current_role() = 'owner') with check (latm.current_role() = 'owner');

commit;

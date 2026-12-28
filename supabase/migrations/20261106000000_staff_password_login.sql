-- =============================================================================
-- J&J Crafts & Sportswear: owner and staff log in with only a password
-- =============================================================================
-- With no username typed, the password itself has to say whose account it is. So:
--   1. Each owner and staff member chooses a new password that no one else on the team
--      uses. private.staff_passwords keeps a salted hash of it, only to find the account;
--      Supabase Auth still checks the password and starts the session.
--   2. The owner can give a staff member a one-time code, good for 24 hours, which has to
--      be changed right after logging in with it.
--   3. 5 wrong passwords lock that device (or, for one never used to log in to the admin,
--      that internet connection) for 15 minutes.
--
-- Everything here is for the server only, except my_staff_checks(). The live site keeps
-- working as it is: it logs people in by username, and knows nothing about these tables.
--
-- Needs 20261104000000_verified_accounts.sql. Safe to run again.
-- =============================================================================

do $$
begin
  if to_regprocedure('public.login_email(text)') is null then
    raise exception 'Run 20261104000000_verified_accounts.sql first. Nothing was changed.';
  end if;
end;
$$;

-- crypt() and gen_salt(). Supabase projects already have it.
create extension if not exists pgcrypto with schema extensions;


-- -----------------------------------------------------------------------------
-- 1. Whose password is it
-- -----------------------------------------------------------------------------

create table if not exists private.staff_passwords (
  user_id        uuid primary key references public.profiles (id) on delete cascade,
  hash           text not null,
  -- Set on a code from the owner: it works until then, and has to be changed.
  one_time_until timestamptz,
  set_at         timestamptz not null default now()
);

comment on table private.staff_passwords is
  'A salted hash of the password each owner and staff member chose for password-only login. No row: they still have to choose one.';

alter table private.staff_passwords enable row level security;
revoke all on private.staff_passwords from public, anon, authenticated;

-- Off the team: their password stops opening the admin, and is chosen again if they come back.
create or replace function private.forget_former_staff()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from private.staff_passwords where user_id = new.id;
  return null;
end;
$$;

revoke execute on function private.forget_former_staff() from public, anon, authenticated;

drop trigger if exists profiles_forget_former_staff on public.profiles;
create trigger profiles_forget_former_staff
  after update of role on public.profiles
  for each row
  when (new.role = 'customer' and old.role <> 'customer')
  execute function private.forget_former_staff();


-- -----------------------------------------------------------------------------
-- 2. Wrong tries
-- -----------------------------------------------------------------------------

create table if not exists private.login_tries (
  -- What's counted: a device or a connection, scrambled by the server so no address is kept.
  key          text primary key,
  fails        integer not null default 0,
  first_at     timestamptz not null default now(),
  locked_until timestamptz
);

comment on table private.login_tries is 'Wrong password-only logins in the last 15 minutes, and what they locked. Cleared by itself.';

alter table private.login_tries enable row level security;
revoke all on private.login_tries from public, anon, authenticated;

-- Counts one try against a key and says when it unlocks, or null.
create or replace function private.count_try(p_key text, p_max integer)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_until timestamptz;
begin
  insert into private.login_tries as t (key, fails) values (p_key, 1)
  on conflict (key) do update set
    fails        = case when t.first_at > now() - interval '15 minutes' then t.fails + 1 else 1 end,
    first_at     = case when t.first_at > now() - interval '15 minutes' then t.first_at else now() end,
    locked_until = null;
  update private.login_tries set locked_until = now() + interval '15 minutes', fails = 0, first_at = now() - interval '15 minutes'
  where key = p_key and fails >= p_max
  returning locked_until into v_until;
  return v_until;
end;
$$;

revoke execute on function private.count_try(text, integer) from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 3. Logging in
-- -----------------------------------------------------------------------------

-- Finds the owner or staff member whose password this is. A right password doesn't clear the
-- count: otherwise someone on the team could guess the owner's password four tries at a time.
create or replace function public.staff_log_in(p_key text, p_password text, p_owner_only boolean default false)
returns table (user_id uuid, email text, username text, tries_left integer, locked_until timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_max   constant integer := 5;
  v_until timestamptz;
  v_user  uuid;
begin
  if coalesce(p_key, '') = '' or coalesce(p_password, '') = '' then
    raise exception 'A key and a password are needed.' using errcode = '22023';
  end if;
  -- One at a time per key, so sending many guesses at once doesn't get past the count.
  perform pg_advisory_xact_lock(hashtextextended(p_key, 0));
  delete from private.login_tries t where t.first_at < now() - interval '1 day' and (t.locked_until is null or t.locked_until < now());

  select t.locked_until into v_until from private.login_tries t where t.key = p_key and t.locked_until > now();
  if found then
    return query select null::uuid, null::text, null::text, 0, v_until;
    return;
  end if;

  select s.user_id into v_user
  from private.staff_passwords s
  join public.profiles p on p.id = s.user_id
  where p.role in ('staff', 'owner')
    and (not p_owner_only or (p.role = 'owner' and s.one_time_until is null))
    and (s.one_time_until is null or s.one_time_until > now())
    and s.hash = extensions.crypt(p_password, s.hash)
  limit 1;

  if v_user is not null then
    return query
      select p.id, u.email::text, p.username, v_max, null::timestamptz
      from public.profiles p join auth.users u on u.id = p.id
      where p.id = v_user;
    return;
  end if;

  v_until := private.count_try(p_key, v_max);
  return query
    select null::uuid, null::text, null::text,
           case when v_until is null then v_max - t.fails else 0 end, v_until
    from private.login_tries t where t.key = p_key;
end;
$$;

-- After someone on the team logs in with their username: is this the password they chose?
-- 'ok', 'change' (they have to choose a new one), or 'expired' (a code from the owner that ran out).
create or replace function public.staff_password_seen(p_user_id uuid, p_password text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row private.staff_passwords;
begin
  select * into v_row from private.staff_passwords where user_id = p_user_id;
  if not found then
    return 'change';
  end if;
  if v_row.hash <> extensions.crypt(p_password, v_row.hash) then
    -- Changed somewhere else, like the Supabase dashboard.
    delete from private.staff_passwords where user_id = p_user_id;
    return 'change';
  end if;
  if v_row.one_time_until is null then
    return 'ok';
  end if;
  return case when v_row.one_time_until > now() then 'change' else 'expired' end;
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. Choosing a password
-- -----------------------------------------------------------------------------

-- Whether someone else on the team has it: 'free', 'taken', or 'wait' after 10 asks in 15
-- minutes, so it can't be used to look for a colleague's password.
create or replace function public.staff_password_check(p_user_id uuid, p_password text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := 'choose:' || p_user_id;
begin
  perform pg_advisory_xact_lock(hashtextextended(v_key, 0));
  if exists (select 1 from private.login_tries t where t.key = v_key and t.locked_until > now()) then
    return 'wait';
  end if;
  perform private.count_try(v_key, 10);
  return case when exists (
    select 1 from private.staff_passwords s
    where s.user_id <> p_user_id and s.hash = extensions.crypt(p_password, s.hash)
  ) then 'taken' else 'free' end;
end;
$$;

-- Records the password Supabase Auth has just accepted. With p_hours it's a one-time code.
create or replace function public.save_staff_password(p_user_id uuid, p_password text, p_hours integer default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.profiles where id = p_user_id and role in ('staff', 'owner')) then
    raise exception 'Only the owner and staff log in this way.' using errcode = '42501';
  end if;
  insert into private.staff_passwords (user_id, hash, one_time_until, set_at)
  values (p_user_id, extensions.crypt(p_password, extensions.gen_salt('bf', 10)), now() + make_interval(hours => p_hours), now())
  on conflict (user_id) do update
  set hash = excluded.hash, one_time_until = excluded.one_time_until, set_at = excluded.set_at;
end;
$$;

-- They have to choose a new one before the admin opens again.
create or replace function public.forget_staff_password(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from private.staff_passwords where user_id = p_user_id;
$$;

revoke execute on function public.staff_log_in(text, text, boolean) from public, anon, authenticated;
revoke execute on function public.staff_password_seen(uuid, text) from public, anon, authenticated;
revoke execute on function public.staff_password_check(uuid, text) from public, anon, authenticated;
revoke execute on function public.save_staff_password(uuid, text, integer) from public, anon, authenticated;
revoke execute on function public.forget_staff_password(uuid) from public, anon, authenticated;
grant execute on function public.staff_log_in(text, text, boolean) to service_role;
grant execute on function public.staff_password_seen(uuid, text) to service_role;
grant execute on function public.staff_password_check(uuid, text) to service_role;
grant execute on function public.save_staff_password(uuid, text, integer) to service_role;
grant execute on function public.forget_staff_password(uuid) to service_role;


-- -----------------------------------------------------------------------------
-- 5. What the signed-in person still has to do
-- -----------------------------------------------------------------------------

-- True until they've chosen their own password. Null for customers.
create or replace function public.my_staff_checks()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (select 1 from private.staff_passwords s where s.user_id = p.id and s.one_time_until is null)
  from public.profiles p
  where p.id = auth.uid() and p.role in ('staff', 'owner');
$$;

revoke execute on function public.my_staff_checks() from public, anon;
grant execute on function public.my_staff_checks() to authenticated;

notify pgrst, 'reload schema';

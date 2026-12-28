-- =============================================================================
-- J&J Crafts & Sportswear: verified emails, the Terms, and order emails
-- =============================================================================
-- What it adds:
--   1. profiles.email_verified_at: set only when a customer types the code sent to their
--      email. Supabase Auth checks the code; a trigger here records it. Until then an
--      account keeps its placeholder address (username@jjsportswear.local).
--   2. terms_agreements: who agreed to which version of the Terms, and when.
--   3. my_account_checks(): what the signed-in customer still has to do.
--   4. login_email(): turns a username into its login address, for the server only, so
--      people can keep logging in by username once their account has a real email.
--   5. email_outbox: order news waiting to be emailed. Filled from the same notifications
--      customers already get in the app, and only for verified emails.
--
-- The live site keeps working as it is: it signs people up and in with placeholder
-- addresses, and nothing here asks its customers for anything. The rules that do are in
-- supabase/launch/20261105000000_launch_verified_accounts.sql, for release day.
--
-- Needs 20261102000000_order_deadlines.sql. Safe to run again.
-- =============================================================================

do $$
begin
  if to_regprocedure('public.extend_payment(uuid, integer)') is null then
    raise exception 'Run 20261102000000_order_deadlines.sql first. Nothing was changed.';
  end if;
end;
$$;


-- -----------------------------------------------------------------------------
-- 1. Verified emails
-- -----------------------------------------------------------------------------

alter table public.profiles add column if not exists email_verified_at timestamptz;
comment on column public.profiles.email_verified_at is
  'When the customer proved this email is theirs with a code. Null: not verified, and email is only what they typed.';

-- The address an account signs in with before its email is verified. It can't receive mail.
create or replace function private.is_placeholder_email(p_email text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_email, '') = '' or lower(p_email) like '%@jjsportswear.local';
$$;

revoke execute on function private.is_placeholder_email(text) from public, anon, authenticated;

-- Supabase Auth changes an address only after its code was typed, so a changed address is a
-- verified one. (One changed in the Supabase dashboard counts too: the shop vouches for it.)
create or replace function private.handle_auth_email_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_placeholder_email(new.email) then
    update public.profiles set email_verified_at = null where id = new.id and email_verified_at is not null;
  else
    update public.profiles set email = lower(new.email), email_verified_at = now() where id = new.id;
  end if;
  return new;
end;
$$;

revoke execute on function private.handle_auth_email_changed() from public, anon, authenticated;

drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function private.handle_auth_email_changed();

-- A verified email can't be typed over from the details form; changing it takes a new code.
create or replace function private.keep_verified_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email_verified_at is not null then
    select lower(u.email) into new.email from auth.users u where u.id = new.id;
  end if;
  return new;
end;
$$;

revoke execute on function private.keep_verified_email() from public, anon, authenticated;

drop trigger if exists profiles_keep_verified_email on public.profiles;
create trigger profiles_keep_verified_email
  before update on public.profiles
  for each row
  when (new.email is distinct from old.email)
  execute function private.keep_verified_email();

-- An account that already has a real login address (made or changed in the dashboard).
update public.profiles p
set email = lower(u.email), email_verified_at = coalesce(u.email_confirmed_at, now())
from auth.users u
where u.id = p.id and p.email_verified_at is null and not private.is_placeholder_email(u.email);

-- 20261030000000_name_parts.sql's sign-up, plus one check. "Confirm email" is off in Supabase,
-- so an account made with a real address would hold that address without proving it's theirs.
-- Both the live site and the new one always sign up with the username's placeholder.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if lower(new.email) is distinct from lower(new.raw_user_meta_data ->> 'username') || '@jjsportswear.local' then
    raise exception 'Accounts start with their username''s address. The email is added and verified after.';
  end if;

  insert into public.profiles (id, username, first_name, middle_name, last_name, suffix, full_name, phone, email, role)
  values (
    new.id,
    new.raw_user_meta_data ->> 'username',
    left(new.raw_user_meta_data ->> 'first_name', 200),
    left(new.raw_user_meta_data ->> 'middle_name', 200),
    left(new.raw_user_meta_data ->> 'last_name', 200),
    new.raw_user_meta_data ->> 'suffix',
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'phone',
    new.raw_user_meta_data ->> 'email',
    'customer'
  );
  return new;
end;
$$;


-- -----------------------------------------------------------------------------
-- 2. Agreeing to the Terms
-- -----------------------------------------------------------------------------

create table if not exists public.terms_agreements (
  user_id   uuid not null references public.profiles (id) on delete cascade,
  -- The date the version was written, like 2026-12-28 (features/shared/terms/model.ts).
  version   text not null check (version ~ '^\d{4}-\d{2}-\d{2}$'),
  agreed_at timestamptz not null default now(),
  primary key (user_id, version)
);

comment on table public.terms_agreements is 'Which version of the Terms each customer agreed to, and when. Written only by agree_to_terms().';

alter table public.terms_agreements enable row level security;
revoke all on public.terms_agreements from anon, authenticated;
grant select on public.terms_agreements to authenticated;

drop policy if exists "terms_agreements: read own or staff" on public.terms_agreements;
create policy "terms_agreements: read own or staff"
  on public.terms_agreements for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_staff()));

create or replace function public.agree_to_terms(p_version text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Log in first.' using errcode = '42501';
  end if;
  insert into public.terms_agreements (user_id, version)
  values (auth.uid(), p_version)
  on conflict do nothing;
end;
$$;

revoke execute on function public.agree_to_terms(text) from public, anon;
grant execute on function public.agree_to_terms(text) to authenticated;


-- -----------------------------------------------------------------------------
-- 3. What the signed-in person still has to do
-- -----------------------------------------------------------------------------

create or replace function public.my_account_checks()
returns table (
  email_verified_at timestamptz,
  -- A code was sent here and hasn't been typed yet.
  pending_email     text,
  code_sent_at      timestamptz,
  -- The latest version agreed to.
  terms_version     text
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.email_verified_at,
         nullif(u.email_change, '')::text,
         case when coalesce(u.email_change, '') <> '' then u.email_change_sent_at end,
         (select max(t.version) from public.terms_agreements t where t.user_id = p.id)
  from public.profiles p
  join auth.users u on u.id = p.id
  where p.id = auth.uid();
$$;

revoke execute on function public.my_account_checks() from public, anon;
grant execute on function public.my_account_checks() to authenticated;


-- -----------------------------------------------------------------------------
-- 4. Logging in by username
-- -----------------------------------------------------------------------------

-- Only the server's secret key can call it: to anyone else it would give away the email
-- behind a username.
create or replace function public.login_email(p_username text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.email::text
  from public.profiles p
  join auth.users u on u.id = p.id
  where lower(p.username) = lower(btrim(p_username));
$$;

revoke execute on function public.login_email(text) from public, anon, authenticated;
grant execute on function public.login_email(text) to service_role;


-- -----------------------------------------------------------------------------
-- 5. Order emails
-- -----------------------------------------------------------------------------

create table if not exists public.email_outbox (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  -- One notification makes one email. Kept when the notification is cleared.
  notification_id uuid not null unique,
  title           text not null,
  message         text not null,
  -- Where the email's button goes, like /orders/<id>.
  path            text not null default '/orders',
  status          text not null default 'waiting' check (status in ('waiting', 'sending', 'sent', 'failed', 'expired')),
  attempts        integer not null default 0,
  next_try_at     timestamptz not null default now(),
  claimed_at      timestamptz,
  sent_at         timestamptz,
  last_error      text,
  created_at      timestamptz not null default now()
);

comment on table public.email_outbox is
  'Order news waiting to be emailed, and what was sent in the last 90 days. The app''s server sends it (features/shared/email). Nobody signed in can read it.';

create index if not exists email_outbox_due_idx on public.email_outbox (next_try_at) where status in ('waiting', 'sending');

alter table public.email_outbox enable row level security;
revoke all on public.email_outbox from anon, authenticated;

-- The news that's also emailed, by the notification's title. A title changed in a later
-- migration has to change here too.
create or replace function private.queue_order_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_path text;
begin
  if not exists (
    select 1 from public.profiles
    where id = new.user_id and role = 'customer' and email_verified_at is not null
  ) then
    return null;
  end if;

  v_path := case new.type
    when 'payment'      then (select '/orders/' || order_id from public.payments where id = new.reference_id)
    when 'ticket'       then (select '/orders/tickets/' || code from public.counter_tickets where id = new.reference_id)
    when 'shop_order'   then '/orders/shop/' || new.reference_id
    when 'custom_order' then '/orders/' || new.reference_id
    when 'order_status' then '/orders/' || new.reference_id
  end;

  insert into public.email_outbox (user_id, notification_id, title, message, path)
  values (new.user_id, new.id, new.title, new.message, coalesce(v_path, '/orders'))
  on conflict (notification_id) do nothing;
  return null;
exception when others then
  -- An email is never worth losing the order or payment it's about.
  raise warning 'Email for notification %: %', new.id, sqlerrm;
  return null;
end;
$$;

revoke execute on function private.queue_order_email() from public, anon, authenticated;

drop trigger if exists notifications_queue_order_email on public.notifications;
create trigger notifications_queue_order_email
  after insert on public.notifications
  for each row
  when (new.title in (
    'Order approved', 'Order accepted',
    '2 days left to pay', '1 day left to pay',
    'Order cancelled',
    'Order not approved', 'Order declined',
    'Payment verified', 'Payment received, more needed', 'Payment rejected',
    'Order ready for pickup'
  ))
  execute function private.queue_order_email();

-- Hands out what's due and marks it taken, so two senders at once never take the same one.
-- One that was taken and never reported back (the server stopped mid-send) comes back after
-- 10 minutes. News older than 12 hours isn't sent: "1 day left" would be wrong by then.
create or replace function public.claim_order_emails(p_limit integer default 20)
returns table (id uuid, email text, first_name text, title text, message text, path text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.email_outbox o where o.created_at < now() - interval '90 days';

  update public.email_outbox o set status = 'expired'
  where o.status in ('waiting', 'sending') and o.created_at < now() - interval '12 hours';

  return query
  with due as (
    select o.id from public.email_outbox o
    where (o.status = 'waiting' and o.next_try_at <= now())
       or (o.status = 'sending' and o.claimed_at < now() - interval '10 minutes')
    order by o.created_at
    limit least(greatest(p_limit, 1), 50)
    for update skip locked
  ), taken as (
    update public.email_outbox o
    set status = 'sending', claimed_at = now(), attempts = o.attempts + 1
    from due
    where o.id = due.id
    returning o.*
  )
  select t.id, u.email::text, p.first_name, t.title, t.message, t.path
  from taken t
  join public.profiles p on p.id = t.user_id
  join auth.users u on u.id = t.user_id
  order by t.created_at;
end;
$$;

-- What happened to one: 'sent', 'retry' (the mail server was busy or refused the login), or
-- 'failed' (the address doesn't exist).
create or replace function public.finish_order_email(p_id uuid, p_outcome text, p_error text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_outcome not in ('sent', 'retry', 'failed') then
    raise exception 'Unknown outcome %', p_outcome using errcode = '22023';
  end if;
  update public.email_outbox
  set status      = case p_outcome when 'retry' then 'waiting' else p_outcome end,
      sent_at     = case when p_outcome = 'sent' then now() end,
      last_error  = left(p_error, 500),
      -- 2, 4, 8, 16, 32 minutes, then every hour.
      next_try_at = case when p_outcome = 'retry' then now() + make_interval(mins => least(60, (2 ^ least(attempts, 6))::integer)) else next_try_at end
  where id = p_id and status = 'sending';
end;
$$;

revoke execute on function public.claim_order_emails(integer) from public, anon, authenticated;
revoke execute on function public.finish_order_email(uuid, text, text) from public, anon, authenticated;
grant execute on function public.claim_order_emails(integer) to service_role;
grant execute on function public.finish_order_email(uuid, text, text) to service_role;

notify pgrst, 'reload schema';

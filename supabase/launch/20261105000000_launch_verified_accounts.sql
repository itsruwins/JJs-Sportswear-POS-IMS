-- =============================================================================
-- LAUNCH DAY ONLY. Run this right AFTER the new site is live, never before.
-- =============================================================================
-- The old site can't verify an email, so running this early stops its customers from
-- ordering, paying, and chatting.
--   * Customers who haven't verified an email and agreed to the Terms can't order, pay,
--     chat, or generate designs, even by going around the site's own screens.
--   * Order emails go out by themselves: once a minute, if any are waiting, the database
--     asks the live site to send them.
--
-- Needs 20261104000000_verified_accounts.sql, and GMAIL_USER, GMAIL_APP_PASSWORD and
-- SUPABASE_SECRET_KEY in Vercel. If the site's address changes, change it below and run this
-- again. Safe to run again.
--
-- To undo it (for a rollback to the old site):
--   drop function private.require_verified_customer() cascade;
--   select cron.unschedule('order-emails');
-- =============================================================================

do $$
begin
  if to_regprocedure('public.my_account_checks()') is null then
    raise exception 'Run 20261104000000_verified_accounts.sql first. Nothing was changed.';
  end if;
end;
$$;

create or replace function private.require_verified_customer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'customer'
      and (p.email_verified_at is null or not exists (select 1 from public.terms_agreements t where t.user_id = p.id))
  ) then
    raise exception 'Refresh the page, then verify your email to continue.' using errcode = 'P0001', detail = 'unverified';
  end if;
  return new;
end;
$$;

revoke execute on function private.require_verified_customer() from public, anon, authenticated;

do $$
declare
  v_table text;
begin
  foreach v_table in array array['shop_orders', 'custom_orders', 'payments', 'chat_messages', 'ai_designs'] loop
    execute format('drop trigger if exists %I on public.%I', v_table || '_require_verified', v_table);
    execute format(
      'create trigger %I before insert on public.%I for each row execute function private.require_verified_customer()',
      v_table || '_require_verified', v_table
    );
  end loop;
end;
$$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net')
     and exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    execute 'create extension if not exists pg_net';
    execute 'create extension if not exists pg_cron with schema pg_catalog';
    execute $job$
      select cron.schedule('order-emails', '* * * * *', $send$
        select net.http_post(url := 'https://jjsportswear.vercel.app/api/emails/send', timeout_milliseconds := 30000)
        where exists (
          select 1 from public.email_outbox
          where (status = 'waiting' and next_try_at <= now())
             or (status = 'sending' and claimed_at < now() - interval '10 minutes')
        )
      $send$)
    $job$;
  else
    raise notice 'pg_net or pg_cron isn''t available here, so nothing sends the emails by itself.';
  end if;
end;
$$;

notify pgrst, 'reload schema';

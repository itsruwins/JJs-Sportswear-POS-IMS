-- =============================================================================
-- Reminders to pick up a finished order
-- =============================================================================
-- The Terms give 30 days to pick up an order once it's ready; after that the shop can void
-- it with no refund. The customer is told when it's ready, and now also:
--   * 15 days after: it's still waiting, and the last day to pick it up;
--   * 25 days after: 5 days left, and what happens then.
-- In the app, and by email like the other order news. Nothing is voided by itself: that
-- stays the owner's decision.
--
-- Only for orders that became ready after their customer agreed to the Terms, so nobody is
-- held to a rule they weren't shown. That also keeps this quiet on the site that is live
-- now, where nobody is asked to agree yet.
--
-- Needs 20261104000000_verified_accounts.sql. Safe to run again.
-- =============================================================================

do $$
begin
  if to_regclass('public.terms_agreements') is null or to_regclass('public.email_outbox') is null then
    raise exception 'Run 20261104000000_verified_accounts.sql first. Nothing was changed.';
  end if;
end;
$$;

-- Compared with ready_at, so an order that goes back for more work starts over.
alter table public.custom_orders add column if not exists pickup_reminded_at timestamptz;
comment on column public.custom_orders.pickup_reminded_at is 'When the customer was last reminded to pick up this order.';

create index if not exists custom_orders_waiting_pickup_idx on public.custom_orders (ready_at) where status = 'ready';

-- Counted in Manila calendar days: ready on the 1st, picked up by the 31st.
create or replace function private.run_pickup_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_days    constant integer := 30;  -- PICKUP_DAYS in features/shared/terms/model.ts
  c_first   constant integer := 15;
  c_last    constant integer := 25;
  v_today   date := (now() at time zone 'Asia/Manila')::date;
  v_order   public.custom_orders;
  v_id      uuid;
  v_ready   date;
  v_until   text;
  v_left    integer;
  v_balance numeric;
  v_done    integer := 0;
begin
  for v_id in
    select o.id from public.custom_orders o
    where o.status = 'ready'
      and v_today - (o.ready_at at time zone 'Asia/Manila')::date between c_first and c_days
      and exists (select 1 from public.terms_agreements t where t.user_id = o.customer_id and t.agreed_at <= o.ready_at)
    order by o.ready_at
  loop
    begin
      select * into v_order from public.custom_orders where id = v_id and status = 'ready' for update skip locked;
      continue when not found;
      v_ready := (v_order.ready_at at time zone 'Asia/Manila')::date;
      v_left  := v_ready + c_days - v_today;
      -- Already reminded for this stage. A missed first reminder isn't sent late, with the last one.
      continue when (v_order.pickup_reminded_at at time zone 'Asia/Manila')::date
                    >= v_ready + case when v_today - v_ready >= c_last then c_last else c_first end;

      v_until   := to_char(v_ready + c_days, 'Mon FMDD');
      v_balance := coalesce(v_order.total_price, 0) - private.order_paid(v_id);
      update public.custom_orders set pickup_reminded_at = now() where id = v_id;
      insert into public.notifications (user_id, title, message, type, reference_id)
      values (
        v_order.customer_id,
        case when v_today - v_ready >= c_last then 'Last days to pick up your order' else 'Your order is waiting for you' end,
        case
          when v_today - v_ready < c_last
            then format('Order %s has been ready since %s. Pick it up at the shop by %s.', v_order.order_number, to_char(v_ready, 'Mon FMDD'), v_until)
          when v_left = 0
            then format('Today is the last day to pick up order %s. After today the shop can void it, and what you paid isn''t refunded.', v_order.order_number)
          else format('%s left to pick up order %s. After %s the shop can void it, and what you paid isn''t refunded.',
                      case when v_left = 1 then '1 day' else v_left || ' days' end, v_order.order_number, v_until)
        end || case when v_balance > 0 then format(' Bring %s for the balance.', private.peso(v_balance)) else '' end,
        'custom_order', v_id
      );
      v_done := v_done + 1;
    exception when others then
      raise warning 'Pickup reminder for order %: %', v_id, sqlerrm;
    end;
  end loop;
  return v_done;
end;
$$;

comment on function private.run_pickup_reminders() is 'Every day at 9 AM Manila time (pg_cron job pickup-reminders): orders not picked up 15 and 25 days after they were ready.';
revoke execute on function private.run_pickup_reminders() from public, anon, authenticated;

-- Emailed too. A trigger of its own, so running 20261104000000 again doesn't drop it.
drop trigger if exists notifications_queue_pickup_email on public.notifications;
create trigger notifications_queue_pickup_email
  after insert on public.notifications
  for each row
  when (new.title in ('Your order is waiting for you', 'Last days to pick up your order'))
  execute function private.queue_order_email();

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    execute 'create extension if not exists pg_cron with schema pg_catalog';
    -- 1:00 UTC is 9:00 in Manila.
    execute $job$ select cron.schedule('pickup-reminders', '0 1 * * *', 'select private.run_pickup_reminders()') $job$;
  else
    raise notice 'pg_cron isn''t available here, so nothing runs private.run_pickup_reminders() by itself.';
  end if;
end;
$$;

notify pgrst, 'reload schema';

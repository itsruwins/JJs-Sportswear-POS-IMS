-- =============================================================================
-- Tell the owner when an order wasn't picked up in 30 days
-- =============================================================================
-- The customer is reminded 15 and 25 days after an order is ready
-- (20261107000000_pickup_reminders.sql). The morning after the 30th day, each owner gets one
-- notice in the admin, which opens the order. The owner decides: message the customer, wait,
-- or cancel it with a reason. Nothing is voided by itself, and no email is sent.
--
-- Like the reminders, only for orders that became ready after their customer agreed to the
-- Terms: the 30 days don't apply to anyone else.
--
-- Run after 20261107000000_pickup_reminders.sql. Safe to run again.
-- =============================================================================

do $$
begin
  if to_regprocedure('private.run_pickup_reminders()') is null then
    raise exception 'Run 20261107000000_pickup_reminders.sql first. Nothing was changed.';
  end if;
end;
$$;

-- Compared with ready_at, so an order that goes back for more work starts over.
alter table public.custom_orders add column if not exists unclaimed_told_at timestamptz;
comment on column public.custom_orders.unclaimed_told_at is 'When the owner was told this order wasn''t picked up in 30 days.';

create or replace function private.run_unclaimed_notices()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_days  constant integer := 30;  -- PICKUP_DAYS in features/shared/terms/model.ts
  v_order public.custom_orders;
  v_id    uuid;
  v_paid  numeric;
  v_done  integer := 0;
begin
  for v_id in
    select o.id from public.custom_orders o
    where o.status = 'ready'
      and (now() at time zone 'Asia/Manila')::date - (o.ready_at at time zone 'Asia/Manila')::date > c_days
      and (o.unclaimed_told_at is null or o.unclaimed_told_at < o.ready_at)
      and exists (select 1 from public.terms_agreements t where t.user_id = o.customer_id and t.agreed_at <= o.ready_at)
    order by o.ready_at
  loop
    begin
      select * into v_order from public.custom_orders where id = v_id and status = 'ready' for update skip locked;
      continue when not found;
      v_paid := private.order_paid(v_id);
      update public.custom_orders set unclaimed_told_at = now() where id = v_id;
      insert into public.notifications (user_id, title, message, type, reference_id)
      select id, 'Order not picked up',
             format('Order %s has been ready since %s, more than %s days. Message the customer, or cancel it.%s',
                    v_order.order_number, to_char(v_order.ready_at at time zone 'Asia/Manila', 'Mon FMDD'), c_days,
                    case when v_paid > 0 then format(' Under the Terms, the %s they paid isn''t refunded.', private.peso(v_paid)) else '' end),
             'custom_order', v_id
      from public.profiles where role = 'owner';
      v_done := v_done + 1;
    exception when others then
      raise warning 'Unclaimed order %: %', v_id, sqlerrm;
    end;
  end loop;
  return v_done;
end;
$$;

comment on function private.run_unclaimed_notices() is 'Every day at 9 AM Manila time (pg_cron job unclaimed-orders): tells the owner about orders not picked up in 30 days.';
revoke execute on function private.run_unclaimed_notices() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    execute 'create extension if not exists pg_cron with schema pg_catalog';
    -- 1:00 UTC is 9:00 in Manila.
    execute $job$ select cron.schedule('unclaimed-orders', '0 1 * * *', 'select private.run_unclaimed_notices()') $job$;
  else
    raise notice 'pg_cron isn''t available here, so nothing runs private.run_unclaimed_notices() by itself.';
  end if;
end;
$$;

notify pgrst, 'reload schema';

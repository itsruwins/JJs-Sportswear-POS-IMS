-- =============================================================================
-- Five days to pay half, or the order is cancelled
-- =============================================================================
-- An approved checkout becomes a real order (custom_orders) under the same SO number,
-- so receipts, checking, refunds, history, and the sales report work for it as they do
-- for custom requests:
--   * approve_shop_order makes the order (accepted, at the checkout's prices) and its
--     ticket, already tied to it. Ready-made pieces stay set aside on the ticket;
--   * custom_orders.kind: 'made' goes through production; 'ready' skips it and is ready
--     for pickup once half is paid. Its pieces turn into sold stock at handover;
--   * custom_orders.pay_by: the deadline for the first half. It pauses while a receipt
--     waits to be checked, and goes away once half is paid, which also moves the order on
--     (to production, or to ready for pickup);
--   * private.run_order_deadlines(), every 5 minutes: reminds the customer at 2 days and
--     1 day, cancels an order nothing was paid on, and tells the owner, once, about one
--     that was only partly paid;
--   * rpc('accept_payment'): staff accept a receipt for the amount that really arrived;
--   * rpc('extend_payment'), rpc('change_order_items'), rpc('accept_custom_order'): the
--     owner only. rpc('hand_over_order'): staff, for checked-out orders paid in full.
--
-- Safe for the site that is live now: orders accepted there get no deadline and follow the
-- rules they always had. The deadline starts only through the new functions. Every
-- statement is safe to run again. Run after 20261101000000_order_approval.sql.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Columns
-- -----------------------------------------------------------------------------

alter table public.custom_orders
  add column if not exists kind            text not null default 'made',
  add column if not exists contact_phone   text,
  add column if not exists pay_started_at  timestamptz,
  add column if not exists pay_by          timestamptz,
  add column if not exists pay_left        interval,
  add column if not exists pay_reminders   smallint not null default 0,
  add column if not exists pay_overdue_at  timestamptz;

alter table public.custom_orders drop constraint if exists custom_orders_kind_check;
alter table public.custom_orders add constraint custom_orders_kind_check check (kind in ('made', 'ready'));
alter table public.custom_orders drop constraint if exists custom_orders_created_via_check;
alter table public.custom_orders add constraint custom_orders_created_via_check check (created_via in ('customer', 'counter', 'shop'));

comment on column public.custom_orders.created_via is 'customer: a custom request; counter: taken at the POS; shop: a checkout the owner approved.';
comment on column public.custom_orders.kind is 'made: goes through production; ready: pieces from the shelf, ready for pickup once half is paid.';
comment on column public.custom_orders.contact_phone is 'The number given at checkout (created_via shop).';
comment on column public.custom_orders.pay_started_at is 'When the time to pay the first half started. Empty on orders without a deadline.';
comment on column public.custom_orders.pay_by is 'The deadline for the first half. Empty once it''s paid, or without a deadline.';
comment on column public.custom_orders.pay_left is 'Set while the deadline is paused (a receipt is being checked): the time that was left.';
comment on column public.custom_orders.pay_reminders is 'Reminders sent for this deadline: 0, 1 (2 days left), 2 (1 day left).';
comment on column public.custom_orders.pay_overdue_at is 'Partly paid when the time ran out: when the owner was asked to decide.';

create index if not exists custom_orders_pay_by_idx on public.custom_orders (pay_by) where pay_by is not null;

alter table public.payments add column if not exists sent_amount numeric(12, 2);
comment on column public.payments.sent_amount is 'What the customer said they sent, when staff accepted the receipt for another amount.';

alter table public.order_status_history add column if not exists automatic boolean not null default false;
comment on column public.order_status_history.automatic is 'Done by the system, not by the person in changed_by.';


-- -----------------------------------------------------------------------------
-- 2. Helpers
-- -----------------------------------------------------------------------------

create or replace function private.peso(p_amount numeric)
returns text language sql immutable set search_path = ''
as $$ select '₱' || to_char(p_amount, 'FM999,999,990.00'); $$;

create or replace function private.manila_time(p_at timestamptz)
returns text language sql immutable set search_path = ''
as $$ select to_char(p_at at time zone 'Asia/Manila', 'Mon FMDD, FMHH12:MI AM'); $$;

-- The reminders a deadline this close has already used up, so none is sent right after
-- the customer was just told the date.
create or replace function private.reminders_used(p_pay_by timestamptz)
returns smallint language sql stable set search_path = ''
as $$
  select (case when p_pay_by <= now() + interval '1 day' then 2
               when p_pay_by <= now() + interval '2 days' then 1
               else 0 end)::smallint;
$$;

-- An unpaid checkout's pieces go back in the customer's cart, as the order has them now.
create or replace function private.order_to_cart(p_order_id uuid)
returns void language sql security definer set search_path = ''
as $$
  insert into public.cart_items (customer_id, variant_id, quantity)
  select o.customer_id, i.variant_id, least(sum(i.quantity), 99)
  from public.custom_order_items i
  join public.custom_orders o on o.id = i.order_id
  where i.order_id = p_order_id and i.variant_id is not null and o.customer_id is not null
  group by o.customer_id, i.variant_id
  on conflict (customer_id, variant_id)
  do update set quantity = least(public.cart_items.quantity + excluded.quantity, 99);
$$;

revoke execute on function private.peso(numeric) from public, anon, authenticated;
revoke execute on function private.manila_time(timestamptz) from public, anon, authenticated;
revoke execute on function private.reminders_used(timestamptz) from public, anon, authenticated;
revoke execute on function private.order_to_cart(uuid) from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 3. Stock set aside: also given back when an approved order is cancelled
-- -----------------------------------------------------------------------------

drop trigger if exists counter_tickets_release_on_close on public.counter_tickets;
create trigger counter_tickets_release_on_close
  after update of status on public.counter_tickets
  for each row
  when (old.status in ('open', 'ordered') and new.status in ('cancelled', 'replaced'))
  execute function private.release_stock_with_ticket();


-- -----------------------------------------------------------------------------
-- 4. Status rules (20261010000000_custom_order_payments.sql, plus ready-made orders)
-- -----------------------------------------------------------------------------

create or replace function private.custom_order_before_status_change()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_paid numeric;
begin
  if new.status is not distinct from old.status then
    return new;
  end if;
  if old.status in ('declined', 'completed', 'cancelled') then
    raise exception 'Order % is already % and its status can no longer change',
      old.order_number, old.status using errcode = 'P0001';
  end if;
  if not (
       (old.status = 'pending'     and new.status in ('accepted', 'declined', 'cancelled'))
    or (old.status = 'accepted'    and new.status = 'in_progress' and old.kind = 'made')
    or (old.status = 'accepted'    and new.status = 'ready'       and old.kind = 'ready')
    or (old.status = 'accepted'    and new.status = 'cancelled')
    or (old.status = 'in_progress' and new.status in ('ready', 'cancelled'))
    or (old.status = 'ready'       and new.status = 'in_progress' and old.kind = 'made')
    or (old.status = 'ready'       and new.status in ('completed', 'cancelled'))
  ) then
    raise exception 'Order % can''t go from % to %', old.order_number, old.status, new.status
      using errcode = 'P0001';
  end if;

  case new.status
    when 'accepted' then
      if new.total_price is null then
        raise exception 'Set the total price before accepting order %', new.order_number
          using errcode = 'P0001';
      end if;
      new.accepted_at := coalesce(new.accepted_at, now());
      new.accepted_by := coalesce(new.accepted_by, auth.uid());
    when 'completed' then
      v_paid := (select coalesce(sum(amount), 0) from public.payments where order_id = new.id and status = 'verified');
      if v_paid < new.total_price
         and not exists (select 1 from public.custom_order_overrides where order_id = new.id and kind = 'pickup') then
        raise exception 'Collect the balance (₱%) before order % is picked up', new.total_price - v_paid, new.order_number
          using errcode = 'P0001';
      end if;
      new.completed_at := coalesce(new.completed_at, now());
    when 'cancelled' then
      new.pay_by := null;
      new.pay_left := null;
      new.pay_overdue_at := null;
    else
      if old.status = 'accepted' then
        -- Inline, not private.order_paid(): this trigger runs as the signed-in user.
        v_paid := (select coalesce(sum(amount), 0) from public.payments where order_id = new.id and status = 'verified');
        if v_paid < ceil(new.total_price / 2)
           and not exists (select 1 from public.custom_order_overrides where order_id = new.id and kind = 'production') then
          raise exception 'Record the down payment (₱%) before production starts on order %', ceil(new.total_price / 2), new.order_number
            using errcode = 'P0001';
        end if;
        new.pay_by := null;
        new.pay_left := null;
        new.pay_overdue_at := null;
      end if;
      if new.status = 'ready' then
        if new.kind = 'made' and (select count(*) from public.custom_order_steps where order_id = new.id) < 5 then
          raise exception 'Finish every production step before marking order % ready', new.order_number
            using errcode = 'P0001';
        end if;
        new.ready_at := now();
      end if;
  end case;
  return new;
end;
$$;

-- The price (20261010120000_custom_order_payment_fixes.sql). A checked-out order's price is
-- its items' price: only change_order_items can move it.
create or replace function private.custom_order_guard_price()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_paid numeric;
begin
  if new.total_price is not distinct from old.total_price then
    return new;
  end if;
  if old.created_via = 'shop' then
    if coalesce(current_setting('app.order_items', true), '') <> old.id::text then
      raise exception 'The price of order % comes from its items', old.order_number using errcode = 'P0001';
    end if;
  elsif old.status not in ('pending', 'accepted') then
    raise exception 'The price of order % can''t change once production has started', old.order_number
      using errcode = 'P0001';
  end if;
  v_paid := (select coalesce(sum(amount), 0) from public.payments where order_id = new.id and status = 'verified');
  if new.total_price is null or new.total_price < v_paid then
    raise exception 'The price can''t be less than the ₱% already paid', v_paid using errcode = 'P0001';
  end if;
  return new;
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. History and notices (20261022000000 and 20261009120000, plus approved checkouts,
--    deadlines, and what the system does by itself)
-- -----------------------------------------------------------------------------

create or replace function private.handle_custom_order_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- An approved checkout writes its own history and notice.
  if new.created_via = 'shop' then
    return null;
  end if;

  insert into public.order_status_history (order_id, status, changed_by)
  values (new.id, new.status, coalesce(new.customer_id, auth.uid()));

  if new.created_via <> 'counter' then
    perform private.notify_staff(
      'New custom order',
      format('Order %s was submitted and is waiting for review.', new.order_number),
      'custom_order',
      new.id
    );
  end if;
  return null;
end;
$$;

create or replace function private.handle_custom_order_status_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_auto    boolean := coalesce(current_setting('app.status_auto', true), '') = '1';
  v_actor   uuid := coalesce(auth.uid(), new.accepted_by, new.customer_id);
  v_note    text := coalesce(
    nullif(current_setting('app.status_note', true), ''),
    case when new.status = 'declined' then new.decline_reason end
  );
  v_reopen  boolean := old.status = 'ready' and new.status = 'in_progress';
  v_paid    numeric := private.order_paid(new.id);
  v_balance numeric := coalesce(new.total_price, 0) - v_paid;
  v_to_cart boolean := new.created_via = 'shop' and v_paid = 0;
begin
  if new.status is not distinct from old.status then
    return null;
  end if;

  insert into public.order_status_history (order_id, status, note, changed_by, automatic)
  values (new.id, new.status, v_note, v_actor, v_auto);

  if v_actor = new.customer_id and not v_auto then
    -- Customer changed their own order (cancellation): tell the shop.
    perform private.notify_staff(
      'Order ' || replace(new.status::text, '_', ' '),
      format('Order %s was %s by the customer.', new.order_number, replace(new.status::text, '_', ' ')),
      'order_status',
      new.id
    );
  else
    insert into public.notifications (user_id, title, message, type, reference_id)
    values (
      new.customer_id,
      case
        when v_reopen then 'Order needs a little more work'
        when new.status = 'accepted'    then 'Order accepted'
        when new.status = 'declined'    then 'Order declined'
        when new.status = 'in_progress' then 'Order in production'
        when new.status = 'ready'       then 'Order ready for pickup'
        when new.status = 'completed'   then 'Order completed'
        when new.status = 'cancelled'   then 'Order cancelled'
        else 'Order updated'
      end,
      case
        when v_reopen then format('Your order %s needs a little more work before pickup. We''ll tell you when it''s ready again.', new.order_number)
        when new.status = 'accepted' and new.pay_by is not null
          then format('Your order %s was accepted. Pay at least %s of %s by %s, at the shop or online.',
                      new.order_number, private.peso(ceil(new.total_price / 2)), private.peso(new.total_price), private.manila_time(new.pay_by))
        when new.status = 'accepted'    then format('Your order %s was accepted. Total: ₱%s.', new.order_number, new.total_price)
        when new.status = 'declined'    then format('Your order %s was declined: %s', new.order_number, new.decline_reason)
        when new.status = 'in_progress' then format('Your order %s is now being made.', new.order_number)
        when new.status = 'ready' and new.pay_started_at is not null and v_balance > 0
          then format('Your order %s is ready for pickup. Bring %s for the balance.', new.order_number, private.peso(v_balance))
        when new.status = 'ready'       then format('Your order %s is ready for pickup.', new.order_number)
        when new.status = 'completed'   then format('Your order %s is complete. Thank you!', new.order_number)
        when new.status = 'cancelled'
          then format('Your order %s was cancelled.%s%s', new.order_number, coalesce(' ' || v_note, ''),
                      case when v_to_cart then ' Its items are back in your cart.' else '' end)
        else format('Your order %s is now %s.', new.order_number, new.status)
      end,
      'order_status',
      new.id
    );
  end if;

  return null;
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. What an approved checkout's order does to its ticket and stock
-- -----------------------------------------------------------------------------
-- Cancelled: the ticket closes, which gives the pieces back, and an order nothing was paid
-- on returns to the cart. Picked up: the pieces set aside become sold ones.

create or replace function private.close_shop_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket uuid;
  v_line   record;
  v_actor  uuid;
begin
  select id into v_ticket from public.counter_tickets where custom_order_id = new.id;

  if new.status = 'cancelled' then
    update public.counter_tickets set status = 'cancelled', closed_at = now()
    where id = v_ticket and status = 'ordered';
    if private.order_paid(new.id) = 0 then
      perform private.order_to_cart(new.id);
    end if;
  elsif new.kind = 'ready' then
    v_actor := private.hold_actor(v_ticket);
    perform private.release_ticket_stock(v_ticket);
    for v_line in
      select variant_id, quantity from public.custom_order_items
      where order_id = new.id and variant_id is not null order by variant_id
    loop
      perform private.apply_stock_change(v_line.variant_id, -v_line.quantity, 'sale', 'Picked up, order ' || new.order_number, new.id, v_actor);
    end loop;
  end if;
  return null;
end;
$$;

revoke execute on function private.close_shop_order() from public, anon, authenticated;

drop trigger if exists custom_orders_close_shop_order on public.custom_orders;
drop trigger if exists custom_orders_zz_close_shop_order on public.custom_orders;
create trigger custom_orders_zz_close_shop_order
  after update of status on public.custom_orders
  for each row
  when (new.created_via = 'shop' and old.status is distinct from new.status and new.status in ('cancelled', 'completed'))
  execute function private.close_shop_order();


-- -----------------------------------------------------------------------------
-- 7. Money moves the deadline and the order
-- -----------------------------------------------------------------------------

-- Pauses, restarts, or clears an accepted order's deadline from what's paid and waiting.
create or replace function private.settle_deadline(p_order_id uuid)
returns public.custom_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.custom_orders;
  v_by    timestamptz;
begin
  select * into v_order from public.custom_orders where id = p_order_id for update;
  if v_order.status <> 'accepted' or v_order.pay_started_at is null or v_order.pay_by is null then
    return v_order;
  end if;

  if private.order_paid(p_order_id) >= ceil(v_order.total_price / 2) then
    update public.custom_orders set pay_by = null, pay_left = null, pay_overdue_at = null
    where id = p_order_id returning * into v_order;
  elsif exists (select 1 from public.payments where order_id = p_order_id and status = 'submitted') then
    if v_order.pay_left is null then
      update public.custom_orders set pay_left = greatest(pay_by - now(), interval '0')
      where id = p_order_id returning * into v_order;
    end if;
  elsif v_order.pay_left is not null then
    -- Checked and still short: the time that was left, and never less than a day.
    v_by := now() + greatest(v_order.pay_left, interval '24 hours');
    update public.custom_orders
    set pay_by = v_by, pay_left = null, pay_overdue_at = null, pay_reminders = private.reminders_used(v_by)
    where id = p_order_id returning * into v_order;
  end if;
  return v_order;
end;
$$;

-- Half is paid (or the owner let it start without): on to production, or ready for pickup.
create or replace function private.start_paid_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.custom_orders;
begin
  select * into v_order from public.custom_orders where id = p_order_id for update;
  if v_order.status <> 'accepted' or v_order.pay_started_at is null then
    return;
  end if;
  if private.order_paid(p_order_id) >= ceil(v_order.total_price / 2)
     or exists (select 1 from public.custom_order_overrides where order_id = p_order_id and kind = 'production') then
    update public.custom_orders
    set status = (case when kind = 'ready' then 'ready' else 'in_progress' end)::public.custom_order_status
    where id = p_order_id;
  end if;
end;
$$;

revoke execute on function private.settle_deadline(uuid) from public, anon, authenticated;
revoke execute on function private.start_paid_order(uuid) from public, anon, authenticated;

-- 20261004000918_initial_schema.sql's notices, plus what's still needed and by when.
create or replace function private.handle_payment_written()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order   public.custom_orders;
  v_label   text := case new.payment_type when 'down_payment' then 'down payment' else 'balance payment' end;
  v_paid    numeric;
  v_waiting boolean;
begin
  if tg_op = 'UPDATE' then
    if new.status is not distinct from old.status then
      return null;
    end if;
  end if;

  v_order := private.settle_deadline(new.order_id);
  v_paid := private.order_paid(new.order_id);
  -- Its time to pay is still running, so the date belongs in the message.
  v_waiting := v_order.status = 'accepted' and v_order.pay_by is not null and v_order.pay_left is null and v_order.pay_by > now();

  if new.status = 'submitted' then
    perform private.notify_staff(
      'Payment submitted',
      format('A %s of %s for order %s is waiting to be checked.', v_label, private.peso(new.amount), v_order.order_number),
      'payment',
      new.id
    );
  elsif new.status = 'verified' then
    insert into public.notifications (user_id, title, message, type, reference_id)
    values (
      v_order.customer_id,
      case when v_waiting then 'Payment received, more needed' else 'Payment verified' end,
      case
        when v_waiting then format('We received %s for order %s. Pay the other %s by %s to keep your order.',
          private.peso(new.amount), v_order.order_number, private.peso(ceil(v_order.total_price / 2) - v_paid), private.manila_time(v_order.pay_by))
        when v_order.pay_started_at is not null and v_order.status <> 'cancelled' and v_paid >= v_order.total_price
          then format('Your payment of %s for order %s was received. It''s paid in full.', private.peso(new.amount), v_order.order_number)
        when v_order.pay_started_at is not null and v_order.status <> 'cancelled' and v_paid >= ceil(v_order.total_price / 2)
          then format('Your payment of %s for order %s was received. The rest, %s, is paid at pickup.',
            private.peso(new.amount), v_order.order_number, private.peso(v_order.total_price - v_paid))
        else format('Your %s of %s for order %s was verified.', v_label, private.peso(new.amount), v_order.order_number)
      end,
      'payment',
      new.id
    );
  elsif new.status = 'rejected' then
    insert into public.notifications (user_id, title, message, type, reference_id)
    values (
      v_order.customer_id,
      'Payment rejected',
      format('Your %s for order %s was rejected: %s.', v_label, v_order.order_number, rtrim(new.rejection_reason, '. '))
        || case when v_waiting then format(' Send it again or pay at the shop by %s.', private.manila_time(v_order.pay_by)) else '' end,
      'payment',
      new.id
    );
  end if;

  if new.status = 'verified' then
    perform private.start_paid_order(new.order_id);
  end if;
  return null;
end;
$$;

-- A lower price can mean the half is already in.
create or replace function private.settle_after_price()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform private.settle_deadline(new.id);
  perform private.start_paid_order(new.id);
  return null;
end;
$$;

revoke execute on function private.settle_after_price() from public, anon, authenticated;

drop trigger if exists custom_orders_settle_after_price on public.custom_orders;
create trigger custom_orders_settle_after_price
  after update of total_price on public.custom_orders
  for each row
  when (new.pay_started_at is not null and new.status = 'accepted' and old.status = 'accepted' and old.total_price is distinct from new.total_price)
  execute function private.settle_after_price();

-- The owner letting an order start without the down payment ends its deadline too.
create or replace function private.start_on_override()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform private.start_paid_order(new.order_id);
  return null;
end;
$$;

revoke execute on function private.start_on_override() from public, anon, authenticated;

drop trigger if exists custom_order_overrides_start on public.custom_order_overrides;
create trigger custom_order_overrides_start
  after insert or update on public.custom_order_overrides
  for each row
  when (new.kind = 'production')
  execute function private.start_on_override();


-- -----------------------------------------------------------------------------
-- 8. What a customer can send online, on orders with a deadline
-- -----------------------------------------------------------------------------
-- Half, or everything (after a short payment: the rest of the half, or everything left),
-- while the time to pay runs. The balance is paid at pickup. Orders without a deadline
-- keep the rules they had. Refusals carry DETAIL 'pay:<why>'.

create or replace function private.check_online_payment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order   public.custom_orders;
  v_counted numeric;
  v_half    numeric;
begin
  select * into v_order from public.custom_orders where id = new.order_id for update;
  if not found or v_order.pay_started_at is null then
    return new;
  end if;
  select coalesce(sum(amount), 0) into v_counted from public.payments
  where order_id = new.order_id and status in ('verified', 'submitted');
  v_half := ceil(v_order.total_price / 2) - v_counted;

  if v_order.status <> 'accepted' then
    raise exception 'The balance is paid at the shop' using errcode = 'P0001', detail = 'pay:at_shop';
  end if;
  if v_half <= 0 then
    raise exception 'A payment is already being checked' using errcode = 'P0001', detail = 'pay:waiting';
  end if;
  if v_order.pay_left is null and v_order.pay_by <= now() then
    raise exception 'The time to pay ran out' using errcode = 'P0001', detail = 'pay:late';
  end if;
  if new.amount <> v_half and new.amount <> v_order.total_price - v_counted then
    raise exception 'Pay half or the full amount' using errcode = 'P0001', detail = 'pay:amount';
  end if;
  return new;
end;
$$;

revoke execute on function private.check_online_payment() from public, anon, authenticated;

drop trigger if exists payments_check_online on public.payments;
create trigger payments_check_online
  before insert on public.payments
  for each row
  when (new.status = 'submitted')
  execute function private.check_online_payment();


-- -----------------------------------------------------------------------------
-- 9. rpc('accept_payment', { p_payment_id, p_received }): staff, for what really arrived
-- -----------------------------------------------------------------------------
-- verify_payment stays for the site that is live now.

create or replace function public.accept_payment(p_payment_id uuid, p_received numeric)
returns public.payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.payments;
  v_order   public.custom_orders;
  v_paid    numeric;
  v_amount  numeric(12, 2) := round(coalesce(p_received, 0), 2);
begin
  if auth.uid() is null or not public.is_staff() then
    raise exception 'Only staff can verify payments' using errcode = '42501';
  end if;
  if v_amount <= 0 then
    raise exception 'Enter the amount received' using errcode = '22023';
  end if;

  select * into v_payment from public.payments where id = p_payment_id;
  if not found then
    raise exception 'Payment not found' using errcode = 'P0002';
  end if;
  -- Lock the order first (the same order every payment function uses), then the payment.
  select * into v_order from public.custom_orders where id = v_payment.order_id for update;
  select * into v_payment from public.payments where id = p_payment_id for update;
  if v_payment.status not in ('pending', 'submitted') then
    raise exception 'This payment was already %', v_payment.status using errcode = 'P0001';
  end if;
  if v_payment.status <> 'submitted' or v_payment.method <> 'e_payment' or v_payment.reference is null then
    raise exception 'Only a submitted e-payment with its reference can be verified' using errcode = 'P0001';
  end if;
  if v_order.status in ('pending', 'declined') then
    raise exception 'Order % is % and can''t take payments', v_order.order_number, v_order.status using errcode = 'P0001';
  end if;
  v_paid := private.order_paid(v_order.id);
  if v_paid + v_amount > v_order.total_price then
    raise exception 'That''s more than the ₱% still due', v_order.total_price - v_paid using errcode = 'P0001';
  end if;

  update public.payments
  set status = 'verified',
      sent_amount = case when v_amount <> amount then amount end,
      amount = v_amount,
      payment_type = case when v_paid < ceil(v_order.total_price / 2) then 'down_payment'::public.payment_type else 'balance'::public.payment_type end
  where id = p_payment_id
  returning * into v_payment;
  return v_payment;
end;
$$;

comment on function public.accept_payment(uuid, numeric) is
  'Staff: verifies a receipt a customer sent, for the amount that reached the shop''s account.';


-- -----------------------------------------------------------------------------
-- 10. rpc('approve_shop_order'): now makes the order as well as the ticket
-- -----------------------------------------------------------------------------

-- The order behind an approved checkout and its ticket. Items and prices come from the ticket.
create or replace function private.order_from_ticket(p_ticket_id uuid, p_pay_by timestamptz)
returns public.custom_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket public.counter_tickets;
  v_shop   public.shop_orders;
  v_order  public.custom_orders;
begin
  select * into v_ticket from public.counter_tickets where id = p_ticket_id for update;
  select * into v_shop from public.shop_orders where id = v_ticket.shop_order_id;

  insert into public.custom_orders (
    order_number, customer_id, description, notes, team_name, needed_by, contact_phone, total_price,
    status, kind, created_via, accepted_by, accepted_at, created_at, pay_started_at, pay_by, pay_reminders
  )
  select v_shop.order_number, v_shop.customer_id,
         left(string_agg(distinct i.product_name, ', '), 500), v_shop.roster, v_shop.team_name, v_shop.needed_by,
         v_shop.contact_phone, sum(i.quantity * i.unit_price),
         'accepted', case when v_shop.kind = 'ready' then 'ready' else 'made' end, 'shop',
         v_shop.decided_by, v_shop.decided_at, v_shop.created_at, now(), p_pay_by, private.reminders_used(p_pay_by)
  from public.counter_ticket_items i
  where i.ticket_id = p_ticket_id
  returning * into v_order;

  insert into public.custom_order_items (order_id, garment, color, size, quantity, product_id, variant_id, unit_price, created_at)
  select v_order.id, i.product_name, i.color, i.size, i.quantity, v.product_id, i.variant_id, i.unit_price,
         now() + i.position * interval '1 millisecond'
  from public.counter_ticket_items i
  left join public.product_variants v on v.id = i.variant_id
  where i.ticket_id = p_ticket_id;

  insert into public.order_status_history (order_id, status, changed_by, created_at)
  values (v_order.id, 'pending', v_shop.customer_id, v_shop.created_at),
         (v_order.id, 'accepted', coalesce(v_shop.decided_by, v_shop.customer_id), v_shop.decided_at);

  update public.counter_tickets
  set status = 'ordered', closed_at = now(), custom_order_id = v_order.id, expires_at = p_pay_by
  where id = p_ticket_id;
  return v_order;
end;
$$;

revoke execute on function private.order_from_ticket(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.approve_shop_order(p_order_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_order   public.shop_orders;
  v_made    public.custom_orders;
  v_missing text;
  v_ticket  uuid;
  v_code    text;
  v_until   timestamptz := now() + interval '5 days';
begin
  if v_uid is null or not public.is_owner() then
    raise exception 'Only the owner can approve orders.' using errcode = '42501';
  end if;
  select * into v_order from public.shop_orders where id = p_order_id for update;
  if not found then
    raise exception 'That order doesn''t exist.' using errcode = 'P0002';
  end if;
  if v_order.status <> 'pending' then
    raise exception 'This order is already %.', v_order.status using errcode = 'P0001', detail = 'state:' || v_order.status;
  end if;

  -- Hold the stock still while it's checked and set aside.
  perform 1 from public.product_variants
  where id in (select variant_id from public.shop_order_items where order_id = v_order.id)
  order by id for update;

  select string_agg(
           concat_ws(', ', i.product_name, nullif(concat_ws(' ', i.size, i.color), ''))
             || case when v.id is null or not v.is_active or not p.is_active then ' (no longer sold)'
                     else ' (' || v.stock_quantity || ' left, ' || i.quantity || ' ordered)' end,
           '; ' order by i.position)
  into v_missing
  from public.shop_order_items i
  left join public.product_variants v on v.id = i.variant_id
  left join public.products p on p.id = v.product_id
  where i.order_id = v_order.id
    and (v.id is null or not v.is_active or not p.is_active
         or (v_order.kind = 'ready' and v.stock_quantity < i.quantity));
  if v_missing is not null then
    raise exception '%', v_missing using errcode = 'P0001', detail = 'unavailable';
  end if;

  update public.shop_orders set status = 'approved', decided_at = now(), decided_by = v_uid where id = v_order.id;

  v_code := private.new_ticket_code();
  insert into public.counter_tickets (code, customer_id, kind, team_name, needed_by, roster, expires_at, shop_order_id)
  values (v_code, v_order.customer_id, v_order.kind, v_order.team_name, v_order.needed_by, v_order.roster, v_until, v_order.id)
  returning id into v_ticket;

  insert into public.counter_ticket_items (ticket_id, position, variant_id, product_name, size, color, unit_price, quantity)
  select v_ticket, position, variant_id, product_name, size, color, unit_price, quantity
  from public.shop_order_items where order_id = v_order.id;

  perform private.hold_ticket_stock(v_ticket);
  v_made := private.order_from_ticket(v_ticket, v_until);

  insert into public.notifications (user_id, title, message, type, reference_id)
  values (
    v_order.customer_id,
    'Order approved',
    format('Order %s is approved. Pay at least %s of %s by %s, online or at the shop.',
           v_made.order_number, private.peso(ceil(v_made.total_price / 2)), private.peso(v_made.total_price), private.manila_time(v_until)),
    'custom_order',
    v_made.id
  );

  return v_code;
end;
$$;

comment on function public.approve_shop_order(uuid) is
  'Owner: approves a pending checkout. Makes its order (5 days to pay at least half) and its ticket, sets ready-made stock aside, and tells the customer. Returns the ticket''s code.';


-- -----------------------------------------------------------------------------
-- 11. rpc('accept_custom_order', { p_order_id, p_total }): a custom request, with a deadline
-- -----------------------------------------------------------------------------

create or replace function public.accept_custom_order(p_order_id uuid, p_total numeric)
returns public.custom_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.custom_orders;
begin
  if auth.uid() is null or not public.is_owner() then
    raise exception 'Only the owner can accept orders' using errcode = '42501';
  end if;
  if coalesce(p_total, 0) <= 0 then
    raise exception 'Set the total price before accepting the order' using errcode = '22023';
  end if;
  select * into v_order from public.custom_orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  if v_order.status <> 'pending' then
    raise exception 'Order % can''t go from % to accepted', v_order.order_number, v_order.status using errcode = 'P0001';
  end if;

  update public.custom_orders
  set total_price = round(p_total, 2), status = 'accepted', pay_started_at = now(), pay_by = now() + interval '5 days', pay_reminders = 0
  where id = p_order_id returning * into v_order;
  return v_order;
end;
$$;


-- -----------------------------------------------------------------------------
-- 12. rpc('extend_payment', { p_order_id, p_days }): the owner gives more time
-- -----------------------------------------------------------------------------

create or replace function public.extend_payment(p_order_id uuid, p_days integer)
returns public.custom_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_order public.custom_orders;
  v_more  interval := make_interval(days => p_days);
  v_by    timestamptz;
  v_days  text := p_days || case when p_days = 1 then ' more day' else ' more days' end;
begin
  if v_uid is null or not public.is_owner() then
    raise exception 'Only the owner can give more time' using errcode = '42501';
  end if;
  if p_days is null or p_days not in (1, 3, 5) then
    raise exception 'Give 1, 3, or 5 days' using errcode = '22023';
  end if;
  select * into v_order from public.custom_orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  if v_order.status <> 'accepted' or v_order.pay_by is null then
    raise exception 'This order isn''t waiting for its down payment' using errcode = 'P0001', detail = 'deadline:none';
  end if;

  -- From the old deadline, or from now if it already passed. Paused: added to the time left.
  v_by := greatest(v_order.pay_by, now()) + v_more;
  update public.custom_orders
  set pay_by = v_by, pay_left = pay_left + v_more, pay_overdue_at = null, pay_reminders = private.reminders_used(v_by)
  where id = p_order_id returning * into v_order;

  insert into public.order_status_history (order_id, status, note, changed_by, created_at)
  values (p_order_id, 'accepted', 'Gave ' || v_days || ' to pay', v_uid, clock_timestamp());
  insert into public.notifications (user_id, title, message, type, reference_id)
  values (
    v_order.customer_id,
    'More time to pay',
    case when v_order.pay_left is null
      then format('You have %s to pay for order %s. The new deadline is %s.', v_days, v_order.order_number, private.manila_time(v_by))
      else format('You have %s to pay for order %s, if it''s needed after your receipt is checked.', v_days, v_order.order_number)
    end,
    'custom_order',
    v_order.id
  );
  return v_order;
end;
$$;


-- -----------------------------------------------------------------------------
-- 13. rpc('change_order_items', { p_order_id, p_items }): the owner, at the counter
-- -----------------------------------------------------------------------------
-- p_items: [{ variant_id, quantity }], the whole order as it should be. Items already on it
-- keep the price they were checked out at; new ones take today's. Refusals carry DETAIL
-- 'items:<why>': state, waiting (a receipt is being checked), empty, quantity, unavailable,
-- stock (the message names what's short), or paid (the total would be under what's paid).

create or replace function public.change_order_items(p_order_id uuid, p_items jsonb)
returns public.custom_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_order  public.custom_orders;
  v_ticket public.counter_tickets;
  v_was    numeric;
  v_total  numeric;
  v_paid   numeric;
  v_short  text;
begin
  if v_uid is null or not public.is_owner() then
    raise exception 'Only the owner can change an approved order' using errcode = '42501';
  end if;
  select * into v_order from public.custom_orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  select * into v_ticket from public.counter_tickets where custom_order_id = p_order_id for update;
  if v_order.created_via <> 'shop' or v_ticket.id is null
     or not (v_order.status = 'accepted' or (v_order.kind = 'ready' and v_order.status = 'ready')) then
    raise exception 'This order''s items can''t change anymore' using errcode = 'P0001', detail = 'items:state';
  end if;
  if exists (select 1 from public.payments where order_id = p_order_id and status = 'submitted') then
    raise exception 'Check the receipt the customer sent first' using errcode = 'P0001', detail = 'items:waiting';
  end if;

  drop table if exists pg_temp._new_items;
  begin
    create temp table _new_items on commit drop as
      select (e.value ->> 'variant_id')::uuid as variant_id, sum((e.value ->> 'quantity')::integer)::integer as quantity, min(e.ordinality) as position
      from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) with ordinality e
      group by 1;
  exception when invalid_text_representation or invalid_parameter_value or numeric_value_out_of_range then
    raise exception 'Those items don''t look right' using errcode = '22023', detail = 'items:quantity';
  end;
  if not exists (select 1 from pg_temp._new_items) then
    raise exception 'An order needs at least one item' using errcode = '22023', detail = 'items:empty';
  end if;
  if exists (select 1 from pg_temp._new_items where variant_id is null or quantity is null or quantity not between 1 and 99) then
    raise exception 'Each item takes 1 to 99 pieces' using errcode = '22023', detail = 'items:quantity';
  end if;

  alter table pg_temp._new_items add column unit_price numeric(12, 2), add column kept boolean;
  update pg_temp._new_items n set unit_price = i.unit_price, kept = true
  from public.custom_order_items i where i.order_id = p_order_id and i.variant_id = n.variant_id;
  update pg_temp._new_items n set unit_price = v.price
  from public.product_variants v join public.products p on p.id = v.product_id
  where n.kept is null and v.id = n.variant_id and v.is_active and p.is_active
    and coalesce(p.made_to_order, false) = (v_order.kind = 'made');
  if exists (select 1 from pg_temp._new_items where unit_price is null) then
    raise exception 'An item isn''t offered for this order' using errcode = 'P0001', detail = 'items:unavailable';
  end if;

  v_was := v_order.total_price;
  v_paid := private.order_paid(p_order_id);
  select sum(quantity * unit_price) into v_total from pg_temp._new_items;
  if v_total < v_paid then
    raise exception 'The total can''t be less than the ₱% already paid', v_paid using errcode = 'P0001', detail = 'items:paid';
  end if;

  if v_order.kind = 'ready' then
    perform private.release_ticket_stock(v_ticket.id);
    perform 1 from public.product_variants where id in (select variant_id from pg_temp._new_items) order by id for update;
    select string_agg(concat_ws(', ', p.name, nullif(concat_ws(' ', v.size, v.color), '')) || ' (' || v.stock_quantity || ' in stock)', '; ' order by n.position)
    into v_short
    from pg_temp._new_items n
    join public.product_variants v on v.id = n.variant_id
    join public.products p on p.id = v.product_id
    where v.stock_quantity < n.quantity;
    if v_short is not null then
      raise exception '%', v_short using errcode = 'P0001', detail = 'items:stock';
    end if;
  end if;

  delete from public.counter_ticket_items where ticket_id = v_ticket.id;
  insert into public.counter_ticket_items (ticket_id, position, variant_id, product_name, size, color, unit_price, quantity)
  select v_ticket.id, row_number() over (order by n.position), v.id, p.name, v.size, v.color, n.unit_price, n.quantity
  from pg_temp._new_items n
  join public.product_variants v on v.id = n.variant_id
  join public.products p on p.id = v.product_id;
  perform private.hold_ticket_stock(v_ticket.id);

  delete from public.custom_order_items where order_id = p_order_id;
  insert into public.custom_order_items (order_id, garment, color, size, quantity, product_id, variant_id, unit_price, created_at)
  select p_order_id, i.product_name, i.color, i.size, i.quantity, v.product_id, i.variant_id, i.unit_price,
         now() + i.position * interval '1 millisecond'
  from public.counter_ticket_items i
  join public.product_variants v on v.id = i.variant_id
  where i.ticket_id = v_ticket.id;

  insert into public.order_status_history (order_id, status, note, changed_by, created_at)
  values (p_order_id, v_order.status,
          'Items changed at the counter' || case when v_total <> v_was then ': ' || private.peso(v_was) || ' to ' || private.peso(v_total) else '' end,
          v_uid, clock_timestamp());
  insert into public.notifications (user_id, title, message, type, reference_id)
  values (v_order.customer_id, 'Order changed',
          format('The shop changed the items on order %s. The total is now %s.', v_order.order_number, private.peso(v_total)),
          'custom_order', p_order_id);

  -- Last: a lower total can put the order over the half and move it on.
  perform set_config('app.order_items', p_order_id::text, true);
  update public.custom_orders
  set total_price = v_total,
      description = (select left(string_agg(distinct garment, ', '), 500) from public.custom_order_items where order_id = p_order_id)
  where id = p_order_id;
  perform set_config('app.order_items', '', true);
  select * into v_order from public.custom_orders where id = p_order_id;
  return v_order;
end;
$$;


-- -----------------------------------------------------------------------------
-- 14. rpc('hand_over_order', { p_order_id }): staff, at the counter
-- -----------------------------------------------------------------------------
-- Checked-out orders only, ready and paid in full (or with the owner's exception; the
-- status rule checks). Custom requests are still completed by the owner.

create or replace function public.hand_over_order(p_order_id uuid)
returns public.custom_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.custom_orders;
begin
  if auth.uid() is null or not public.is_staff() then
    raise exception 'Only staff can hand over orders' using errcode = '42501';
  end if;
  select * into v_order from public.custom_orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  if v_order.created_via <> 'shop' and not public.is_owner() then
    raise exception 'The owner completes custom orders' using errcode = '42501';
  end if;
  if v_order.status <> 'ready' then
    raise exception 'Order % can''t go from % to completed', v_order.order_number, v_order.status using errcode = 'P0001';
  end if;
  update public.custom_orders set status = 'completed' where id = p_order_id returning * into v_order;
  return v_order;
end;
$$;

revoke execute on function public.accept_payment(uuid, numeric) from public, anon;
revoke execute on function public.accept_custom_order(uuid, numeric) from public, anon;
revoke execute on function public.extend_payment(uuid, integer) from public, anon;
revoke execute on function public.change_order_items(uuid, jsonb) from public, anon;
revoke execute on function public.hand_over_order(uuid) from public, anon;
grant execute on function public.accept_payment(uuid, numeric) to authenticated;
grant execute on function public.accept_custom_order(uuid, numeric) to authenticated;
grant execute on function public.extend_payment(uuid, integer) to authenticated;
grant execute on function public.change_order_items(uuid, jsonb) to authenticated;
grant execute on function public.hand_over_order(uuid) to authenticated;


-- -----------------------------------------------------------------------------
-- 15. The clock: reminders, cancelling, and asking the owner
-- -----------------------------------------------------------------------------
-- Each order is handled on its own, so one that fails never holds up the rest.

create or replace function private.run_order_deadlines()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.custom_orders;
  v_id    uuid;
  v_paid  numeric;
  v_half  numeric;
  v_done  integer := 0;
begin
  for v_id in
    select id from public.custom_orders
    where status = 'accepted' and pay_by is not null and pay_left is null
      and (pay_by <= now()
           or (pay_reminders < 2 and pay_by <= now() + interval '1 day')
           or (pay_reminders < 1 and pay_by <= now() + interval '2 days'))
    order by pay_by
  loop
    begin
      select * into v_order from public.custom_orders
      where id = v_id and status = 'accepted' and pay_by is not null and pay_left is null
      for update skip locked;
      continue when not found;
      -- A receipt that's in is always looked at first.
      continue when exists (select 1 from public.payments where order_id = v_id and status = 'submitted');
      v_paid := private.order_paid(v_id);
      v_half := ceil(v_order.total_price / 2);

      if v_order.pay_by > now() then
        update public.custom_orders set pay_reminders = private.reminders_used(pay_by) where id = v_id;
        insert into public.notifications (user_id, title, message, type, reference_id)
        values (
          v_order.customer_id,
          case when v_order.pay_by <= now() + interval '1 day' then '1 day left to pay' else '2 days left to pay' end,
          format('Pay %s for order %s by %s, online or at the shop, or it will be cancelled.',
                 private.peso(v_half - v_paid), v_order.order_number, private.manila_time(v_order.pay_by)),
          'custom_order', v_id
        );
        v_done := v_done + 1;
      elsif v_paid = 0 then
        perform set_config('app.status_auto', '1', true);
        perform set_config('app.status_note', 'The 50% down payment didn''t arrive in time.', true);
        update public.custom_orders set status = 'cancelled' where id = v_id;
        perform set_config('app.status_auto', '', true);
        perform set_config('app.status_note', '', true);
        perform private.notify_staff(
          'Order cancelled, not paid',
          format('Order %s was cancelled by itself: no down payment by %s.', v_order.order_number, private.manila_time(v_order.pay_by)),
          'custom_order', v_id
        );
        v_done := v_done + 1;
      elsif v_order.pay_overdue_at is null then
        update public.custom_orders set pay_overdue_at = now() where id = v_id;
        insert into public.notifications (user_id, title, message, type, reference_id)
        select id, 'Partly paid, time is up',
               format('Order %s has %s of the %s down payment. Give more time, or cancel it.', v_order.order_number, private.peso(v_paid), private.peso(v_half)),
               'custom_order', v_id
        from public.profiles where role = 'owner';
        insert into public.notifications (user_id, title, message, type, reference_id)
        values (
          v_order.customer_id, 'Time to pay is up',
          format('Order %s still needs %s. The shop will decide whether to give you more time. Message or visit the shop.', v_order.order_number, private.peso(v_half - v_paid)),
          'custom_order', v_id
        );
        v_done := v_done + 1;
      end if;
    exception when others then
      perform set_config('app.status_auto', '', true);
      perform set_config('app.status_note', '', true);
      raise warning 'Deadline of order %: %', v_id, sqlerrm;
    end;
  end loop;
  return v_done;
end;
$$;

comment on function private.run_order_deadlines() is
  'Every 5 minutes (pg_cron job order-deadlines): payment reminders, automatic cancelling, and the owner''s notice about partly paid orders.';
revoke execute on function private.run_order_deadlines() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    execute 'create extension if not exists pg_cron with schema pg_catalog';
    execute $job$ select cron.schedule('order-deadlines', '*/5 * * * *', 'select private.run_order_deadlines()') $job$;
  else
    raise notice 'pg_cron isn''t available here, so nothing runs private.run_order_deadlines() by itself.';
  end if;
end;
$$;


-- -----------------------------------------------------------------------------
-- 16. Approved before this update: their tickets get an order, with at least a day to pay
-- -----------------------------------------------------------------------------

do $$
declare
  v_id uuid;
  v_by timestamptz;
begin
  for v_id, v_by in
    select id, greatest(expires_at, now() + interval '1 day') from public.counter_tickets
    where shop_order_id is not null and status = 'open' and custom_order_id is null
  loop
    perform private.order_from_ticket(v_id, v_by);
  end loop;
end;
$$;


-- -----------------------------------------------------------------------------
-- 17. rpc('sales_report'): ready-made orders count as sold on the day they're picked up
-- -----------------------------------------------------------------------------
-- As in 20261031000000_order_money_in_sales.sql. Only `lines` changed, so pieces and the
-- product and size lists now include them (items_revenue is their total, for shares). Their
-- money was already counted as it was paid.

create or replace function public.sales_report(
  p_from   timestamptz,
  p_to     timestamptz,
  p_bucket text default 'day'
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not public.is_owner() then
    raise exception 'Only owners can see sales reports' using errcode = '42501';
  end if;
  if p_to is null or (p_from is not null and p_from >= p_to) then
    raise exception 'The period needs an end after its start' using errcode = '22023';
  end if;
  if p_bucket not in ('hour', 'day', 'month') then
    raise exception 'Bucket must be hour, day, or month' using errcode = '22023';
  end if;

  with period as (
    select s.*
    from public.sales s
    where s.created_at < p_to
      and (p_from is null or s.created_at >= p_from)
  ),
  live as (
    select * from period where voided_at is null
  ),
  lines as (
    select i.quantity, i.subtotal, v.id as variant_id, v.size, v.color, p.id as product_id, p.name
    from live
    join public.sale_items i on i.sale_id = live.id
    join public.product_variants v on v.id = i.variant_id
    join public.products p on p.id = v.product_id
    union all
    select i.quantity, i.quantity * i.unit_price, v.id, v.size, v.color, p.id, p.name
    from public.custom_orders o
    join public.custom_order_items i on i.order_id = o.id
    join public.product_variants v on v.id = i.variant_id
    join public.products p on p.id = v.product_id
    where o.kind = 'ready' and o.status = 'completed'
      and o.completed_at < p_to
      and (p_from is null or o.completed_at >= p_from)
  ),
  pays as (
    select sp.provider, sp.amount
    from live
    join public.sale_payments sp on sp.sale_id = live.id
    where sp.method = 'e_payment'
  ),
  order_pays as (
    select p.amount, p.verified_at as at,
           case when p.method = 'cash' then null else coalesce(p.provider, 'gcash') end as provider
    from public.payments p
    where p.status = 'verified'
      and p.verified_at < p_to
      and (p_from is null or p.verified_at >= p_from)
  ),
  refunds as (
    select r.amount, r.created_at as at,
           case when r.method = 'cash' then null else 'gcash' end as provider
    from public.custom_order_refunds r
    where r.created_at < p_to
      and (p_from is null or r.created_at >= p_from)
  ),
  -- Every e-payment in, less e-payment refunds, by provider.
  provider_money as (
    select provider, amount from pays
    union all
    select provider, amount from order_pays where provider is not null
    union all
    select provider, -amount from refunds where provider is not null
  ),
  -- One row per thing that moved money, for the series.
  events as (
    select created_at as at, subtotal as amount, 0::numeric as orders, 1 as sale from live
    union all
    select at, amount, amount, 0 from order_pays
    union all
    select at, -amount, -amount, 0 from refunds
  )
  select jsonb_build_object(
    'totals', (
      select jsonb_build_object(
        'sales',               (select count(*) from live),
        'shelf_revenue',       (select coalesce(sum(subtotal), 0) from live),
        'order_payments',      (select coalesce(sum(amount), 0) from order_pays),
        'order_payment_count', (select count(*) from order_pays),
        'refunds',             (select coalesce(sum(amount), 0) from refunds),
        'refund_count',        (select count(*) from refunds),
        'revenue',             (select coalesce(sum(amount), 0) from events),
        'pieces',              (select coalesce(sum(quantity), 0) from lines),
        'items_revenue',       (select coalesce(sum(subtotal), 0) from lines),
        'cash',                (select coalesce(sum(amount), 0) from events) - (select coalesce(sum(amount), 0) from provider_money),
        'e_payment',           (select coalesce(sum(amount), 0) from provider_money),
        'voided',              (select count(*) from period where voided_at is not null),
        'voided_revenue',      (select coalesce(sum(subtotal), 0) from period where voided_at is not null),
        'providers', coalesce((
          select jsonb_agg(jsonb_build_object('code', pr.code, 'name', pr.name, 'revenue', t.revenue) order by pr.sort_order, pr.name)
          from (select provider, sum(amount) as revenue from provider_money group by provider) t
          join public.payment_providers pr on pr.code = t.provider
          where t.revenue <> 0
        ), '[]'::jsonb)
      )
    ),
    'series', coalesce((
      select jsonb_agg(jsonb_build_object('bucket', bucket, 'sales', sales, 'revenue', revenue, 'orders', orders) order by bucket)
      from (
        select
          case p_bucket
            when 'hour'  then to_char(at at time zone 'Asia/Manila', 'HH24')
            when 'month' then to_char(at at time zone 'Asia/Manila', 'YYYY-MM')
            else              to_char(at at time zone 'Asia/Manila', 'YYYY-MM-DD')
          end as bucket,
          sum(sale) as sales,
          sum(amount) as revenue,
          sum(orders) as orders
        from events
        group by 1
      ) b
    ), '[]'::jsonb),
    'products', coalesce((
      select jsonb_agg(row_to_json(t)::jsonb order by t.revenue desc, t.pieces desc, t.name, t.product_id)
      from (
        select product_id, name, sum(quantity) as pieces, sum(subtotal) as revenue
        from lines
        group by product_id, name
        order by revenue desc, pieces desc, name, product_id
        limit 10
      ) t
    ), '[]'::jsonb),
    'variants', coalesce((
      select jsonb_agg(row_to_json(t)::jsonb order by t.pieces desc, t.revenue desc, t.name, t.variant_id)
      from (
        select variant_id, product_id, name, size, color, sum(quantity) as pieces, sum(subtotal) as revenue
        from lines
        group by variant_id, product_id, name, size, color
        order by pieces desc, revenue desc, name, variant_id
        limit 10
      ) t
    ), '[]'::jsonb),
    'cashiers', coalesce((
      select jsonb_agg(row_to_json(t)::jsonb order by t.revenue desc, t.username)
      from (
        select pr.id, pr.username, pr.full_name, count(*) as sales, sum(live.subtotal) as revenue
        from live
        join public.profiles pr on pr.id = live.cashier_id
        group by pr.id, pr.username, pr.full_name
      ) t
    ), '[]'::jsonb)
  )
  into v_result;

  return v_result;
end;
$$;

-- Lets the app see the new functions right away.
notify pgrst, 'reload schema';

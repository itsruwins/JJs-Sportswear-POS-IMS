-- =============================================================================
-- How the price of a custom order was worked out
-- =============================================================================
-- The owner prices a custom request with lines that add up to the total (Jersey 5 x 450,
-- Rush fee 250, a discount) and a written reason. Both are required, and the customer sees
-- them with the order. The reason is also in the "Order accepted" notice and its email.
--
--   * rpc('accept_priced_order', { p_order_id, p_lines, p_reason }) accepts a request.
--   * rpc('change_order_price', { p_order_id, p_lines, p_reason }) changes the price of an
--     accepted order before production starts, and tells the customer the old price, the new
--     one, and why.
--
-- accept_custom_order and the owner's right to update total_price stay, so the site that is
-- live now keeps working. A price set that way has no lines or reason to show. Checked-out
-- orders aren't touched: their price comes from their items.
--
-- Run after 20261108000000_unclaimed_order_notice.sql. Safe to run again.
-- =============================================================================

do $$
begin
  if to_regprocedure('private.run_unclaimed_notices()') is null then
    raise exception 'Run 20261108000000_unclaimed_order_notice.sql first. Nothing was changed.';
  end if;
end;
$$;


-- -----------------------------------------------------------------------------
-- 1. Where it's kept
-- -----------------------------------------------------------------------------
-- No update rights on these: only the two functions below write them. Whoever can read the
-- order can read them.

alter table public.custom_orders add column if not exists price_lines jsonb;
alter table public.custom_orders add column if not exists price_reason text;
comment on column public.custom_orders.price_lines is 'What the price is made of: [{ label, quantity, price }], adding up to total_price. A discount has a negative price.';
comment on column public.custom_orders.price_reason is 'Why the order costs this much, in the owner''s words. The customer reads it.';

-- A price set without its lines and reason (the older way) must not keep the ones before it.
create or replace function private.custom_order_price_details()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.total_price is distinct from old.total_price
     and new.price_lines is not distinct from old.price_lines then
    new.price_lines := null;
    new.price_reason := null;
  end if;
  return new;
end;
$$;

revoke execute on function private.custom_order_price_details() from public, anon, authenticated;

drop trigger if exists custom_orders_price_details on public.custom_orders;
create trigger custom_orders_price_details
  before update of total_price on public.custom_orders
  for each row execute function private.custom_order_price_details();


-- -----------------------------------------------------------------------------
-- 2. Checking what the owner wrote
-- -----------------------------------------------------------------------------
-- The same limits as features/shared/orders/pricing.ts. Refusals carry DETAIL 'price:<why>'.

create or replace function private.clean_price_lines(p_lines jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_line     jsonb;
  v_label    text;
  v_quantity numeric;
  v_price    numeric;
  v_out      jsonb := '[]'::jsonb;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 20 then
    raise exception 'A price takes 1 to 20 lines' using errcode = '22023', detail = 'price:lines';
  end if;
  for v_line in select value from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(v_line) <> 'object'
       or coalesce(jsonb_typeof(v_line -> 'quantity'), '') <> 'number'
       or coalesce(jsonb_typeof(v_line -> 'price'), '') <> 'number' then
      raise exception 'Those price lines don''t look right' using errcode = '22023', detail = 'price:lines';
    end if;
    v_label := btrim(coalesce(v_line ->> 'label', ''));
    v_quantity := (v_line ->> 'quantity')::numeric;
    v_price := round((v_line ->> 'price')::numeric, 2);
    if char_length(v_label) not between 1 and 80
       or v_quantity <> trunc(v_quantity) or v_quantity not between 1 and 9999
       or abs(v_price) >= 10000000 then
      raise exception 'Those price lines don''t look right' using errcode = '22023', detail = 'price:lines';
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object('label', v_label, 'quantity', v_quantity::integer, 'price', v_price));
  end loop;
  return v_out;
end;
$$;

create or replace function private.price_lines_total(p_lines jsonb)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_total numeric;
begin
  select sum((l ->> 'quantity')::numeric * (l ->> 'price')::numeric) into v_total from jsonb_array_elements(p_lines) l;
  if coalesce(v_total, 0) <= 0 or v_total >= 10000000 then
    raise exception 'The lines have to add up to a price' using errcode = '22023', detail = 'price:total';
  end if;
  return v_total;
end;
$$;

create or replace function private.clean_price_reason(p_reason text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if char_length(v_reason) not between 3 and 500 then
    raise exception 'Write the reason for the price, up to 500 characters' using errcode = '22023', detail = 'price:reason';
  end if;
  return v_reason;
end;
$$;

revoke execute on function private.clean_price_lines(jsonb) from public, anon, authenticated;
revoke execute on function private.price_lines_total(jsonb) from public, anon, authenticated;
revoke execute on function private.clean_price_reason(text) from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 3. The notice (20261102000000, plus the reason for the price)
-- -----------------------------------------------------------------------------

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
          then format('Your order %s was accepted. Pay at least %s of %s by %s, at the shop or online.%s',
                      new.order_number, private.peso(ceil(new.total_price / 2)), private.peso(new.total_price), private.manila_time(new.pay_by),
                      coalesce(' Reason for the price: ' || new.price_reason, ''))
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
-- 4. rpc('accept_priced_order', { p_order_id, p_lines, p_reason })
-- -----------------------------------------------------------------------------
-- accept_custom_order (20261102000000), with the lines and reason in place of a bare total.

create or replace function public.accept_priced_order(p_order_id uuid, p_lines jsonb, p_reason text)
returns public.custom_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order  public.custom_orders;
  v_lines  jsonb;
  v_reason text;
  v_total  numeric;
begin
  if auth.uid() is null or not public.is_owner() then
    raise exception 'Only the owner can accept orders' using errcode = '42501';
  end if;
  v_lines := private.clean_price_lines(p_lines);
  v_total := private.price_lines_total(v_lines);
  v_reason := private.clean_price_reason(p_reason);

  select * into v_order from public.custom_orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  if v_order.status <> 'pending' then
    raise exception 'Order % can''t go from % to accepted', v_order.order_number, v_order.status using errcode = 'P0001';
  end if;

  update public.custom_orders
  set total_price = v_total, price_lines = v_lines, price_reason = v_reason,
      status = 'accepted', pay_started_at = now(), pay_by = now() + interval '5 days', pay_reminders = 0
  where id = p_order_id returning * into v_order;
  return v_order;
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. rpc('change_order_price', { p_order_id, p_lines, p_reason })
-- -----------------------------------------------------------------------------
-- Like change_order_items: not while a receipt is being checked, since it was paid against
-- the price before this one. DETAIL 'price:state' or 'price:waiting' when it's refused.

create or replace function public.change_order_price(p_order_id uuid, p_lines jsonb, p_reason text)
returns public.custom_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_order  public.custom_orders;
  v_lines  jsonb;
  v_reason text;
  v_total  numeric;
  v_moved  boolean;
begin
  if v_uid is null or not public.is_owner() then
    raise exception 'Only the owner can change the price' using errcode = '42501';
  end if;
  v_lines := private.clean_price_lines(p_lines);
  v_total := private.price_lines_total(v_lines);
  v_reason := private.clean_price_reason(p_reason);

  select * into v_order from public.custom_orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found' using errcode = 'P0002';
  end if;
  if v_order.status <> 'accepted' or v_order.created_via = 'shop' then
    raise exception 'The price of order % can''t change anymore', v_order.order_number using errcode = 'P0001', detail = 'price:state';
  end if;
  if exists (select 1 from public.payments where order_id = p_order_id and status = 'submitted') then
    raise exception 'Check the receipt the customer sent first' using errcode = 'P0001', detail = 'price:waiting';
  end if;
  -- Sent twice, or saved without a change: nothing to tell anyone.
  if v_order.price_lines = v_lines and v_order.price_reason = v_reason then
    return v_order;
  end if;
  v_moved := v_total is distinct from v_order.total_price;

  insert into public.order_status_history (order_id, status, note, changed_by, created_at)
  values (p_order_id, v_order.status,
          case when v_moved
            then format('Price changed: %s to %s. Reason: %s', private.peso(v_order.total_price), private.peso(v_total), v_reason)
            else format('Price explained. Reason: %s', v_reason)
          end,
          v_uid, clock_timestamp());

  -- A counter order's buyer may have no account.
  if v_order.customer_id is not null then
    insert into public.notifications (user_id, title, message, type, reference_id)
    values (v_order.customer_id,
            case when v_moved then 'Price changed' else 'Price explained' end,
            case when v_moved
              then format('The price of your order %s changed from %s to %s. Reason: %s',
                          v_order.order_number, private.peso(v_order.total_price), private.peso(v_total), v_reason)
              else format('The shop explained the price of your order %s, which is still %s. Reason: %s',
                          v_order.order_number, private.peso(v_total), v_reason)
            end,
            'custom_order', p_order_id);
  end if;

  -- Last: a lower total can put the order over the half and move it on.
  update public.custom_orders
  set total_price = v_total, price_lines = v_lines, price_reason = v_reason
  where id = p_order_id;
  select * into v_order from public.custom_orders where id = p_order_id;
  return v_order;
end;
$$;

revoke execute on function public.accept_priced_order(uuid, jsonb, text) from public, anon;
revoke execute on function public.change_order_price(uuid, jsonb, text) from public, anon;
grant execute on function public.accept_priced_order(uuid, jsonb, text) to authenticated;
grant execute on function public.change_order_price(uuid, jsonb, text) to authenticated;

-- A changed price is emailed too. A trigger of its own, like the pickup reminders'.
drop trigger if exists notifications_queue_price_email on public.notifications;
create trigger notifications_queue_price_email
  after insert on public.notifications
  for each row
  when (new.title = 'Price changed')
  execute function private.queue_order_email();

notify pgrst, 'reload schema';

-- =============================================================================
-- J&J Sportswear: remove the test account's orders
-- =============================================================================
-- For after testing order approval on the live database. It touches only what came from
-- the test account's own checkouts (shop_orders), and follows each one to:
--   * its counter ticket, and the order or sale made from it, with their payments, refunds,
--     and production records;
--   * the notifications about them, the customer's and the staff's;
--   * their stock changes, which are undone: the count goes back to what it would have been.
-- Kept: the account itself, its cart, chats, saved designs, custom requests, and any ticket
-- from before order approval. Uploaded photos and receipts can't be deleted with SQL.
--
-- HOW TO RUN (Supabase SQL editor):
--   1. Run it as it is. It changes nothing: it stops with a message that starts with
--      "DRY RUN" and says what it would remove.
--   2. If that looks right, change `false` to `true` on the v_delete line and run it again.
--      THAT CANNOT BE UNDONE.
--
-- Needs migration 20261101000000_order_approval.sql; works before and after
-- 20261102000000_order_deadlines.sql.
-- =============================================================================

do $$
declare
  v_delete   constant boolean := false;  -- ← true to really delete
  v_username constant text    := 'acer'; -- the test account, without the @

  v_customer uuid;
  v_orders   uuid[];
  v_tickets  uuid[];
  v_sales    uuid[];
  v_customs  uuid[];
  v_payments uuid[];
  v_notes    integer;
  v_stock    integer;
  v_summary  text;
begin
  select id into v_customer from public.profiles where lower(username) = v_username and role = 'customer';
  if v_customer is null then
    raise exception 'There is no customer account called @%. Nothing was changed.', v_username;
  end if;

  select coalesce(array_agg(id), '{}') into v_orders from public.shop_orders where customer_id = v_customer;
  select coalesce(array_agg(id), '{}'),
         coalesce(array_agg(sale_id) filter (where sale_id is not null), '{}'),
         coalesce(array_agg(custom_order_id) filter (where custom_order_id is not null), '{}')
  into v_tickets, v_sales, v_customs
  from public.counter_tickets where shop_order_id = any (v_orders) and customer_id = v_customer;

  -- A voided sale lets go of its ticket; its stock and notes still name the ticket's code.
  select v_sales || coalesce(array_agg(s.id), '{}') into v_sales
  from public.sales s
  where s.id <> all (v_sales)
    and s.ticket_code in (select code from public.counter_tickets where id = any (v_tickets));
  select coalesce(array_agg(id), '{}') into v_payments from public.payments where order_id = any (v_customs);

  -- Deleting a ticket first puts back whatever it still holds.
  delete from public.counter_tickets where id = any (v_tickets);

  -- Undo what's left of their stock changes, then drop them from the history.
  update public.product_variants v
  set stock_quantity = v.stock_quantity - m.net
  from (
    select variant_id, sum(quantity)::integer as net
    from public.inventory_transactions
    where reference_id = any (v_tickets || v_sales || v_customs)
    group by variant_id
  ) m
  where v.id = m.variant_id and m.net <> 0;
  delete from public.inventory_transactions where reference_id = any (v_tickets || v_sales || v_customs);
  get diagnostics v_stock = row_count;

  delete from public.sales where id = any (v_sales);
  delete from public.custom_order_refunds where order_id = any (v_customs);
  delete from public.payments where order_id = any (v_customs);
  delete from public.custom_orders where id = any (v_customs);
  delete from public.shop_orders where id = any (v_orders);

  -- Last, so notes written by the deletes above go too.
  delete from public.notifications
  where reference_id = any (v_orders || v_tickets || v_sales || v_customs || v_payments);
  get diagnostics v_notes = row_count;

  v_summary := format(
    '%s checkouts, %s tickets, %s counter sales, %s approved orders, %s payments, %s notifications, %s stock history lines (stock put back) from @%s',
    cardinality(v_orders), cardinality(v_tickets), cardinality(v_sales), cardinality(v_customs), cardinality(v_payments), v_notes, v_stock, v_username
  );
  if not v_delete then
    raise exception 'DRY RUN, nothing was changed. This would remove: %.', v_summary;
  end if;
  raise notice 'Removed: %.', v_summary;
end;
$$;

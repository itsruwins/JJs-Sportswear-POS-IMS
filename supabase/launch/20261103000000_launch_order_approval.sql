-- =============================================================================
-- LAUNCH DAY ONLY. Run this right AFTER the new site is live, never before.
-- =============================================================================
-- It closes the two old ways around the new order rules. The old site still uses both, so
-- running this early stops customers there from checking out.
--   * create_counter_ticket: the cart no longer turns straight into a ticket. A page left
--     open from the old site is told to refresh. Tickets already made keep working at the
--     counter until they run out (3 days).
--   * Online payments: only for the down payment (or everything at once) on an accepted
--     order. The balance is paid at pickup, on every order.
--
-- Needs 20261102000000_order_deadlines.sql. Safe to run again.
-- It isn't in supabase/migrations so it can't be run by accident with the others. If the
-- new site ever has to be rolled back, run 20261101000000_order_approval.sql and then
-- 20261102000000_order_deadlines.sql again, and the policy in section 4 of
-- 20261019000000_custom_order_e_payments.sql.
-- =============================================================================

do $$
begin
  if to_regprocedure('public.extend_payment(uuid, integer)') is null then
    raise exception 'Run 20261102000000_order_deadlines.sql first. Nothing was changed.';
  end if;
end;
$$;

create or replace function public.create_counter_ticket(p_kind text default 'ready')
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'Checkout has changed. Refresh the page to order.' using errcode = 'P0001', detail = 'retired';
end;
$$;

drop policy if exists "payments: customer submit" on public.payments;
create policy "payments: customer submit"
  on public.payments for insert to authenticated
  with check (
    status = 'submitted'
    and method = 'e_payment'
    and reference is not null
    and gcash_reference is null
    and rejection_reason is null
    and exists (select 1 from public.payment_providers p where p.code = provider and p.is_active and p.accepts_online)
    and exists (
      select 1 from public.custom_orders o
      where o.id = order_id
        and o.customer_id = (select auth.uid())
        and o.status = 'accepted'
    )
  );

notify pgrst, 'reload schema';

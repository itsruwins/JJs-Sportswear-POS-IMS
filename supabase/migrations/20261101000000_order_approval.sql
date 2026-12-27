-- =============================================================================
-- Order approval
-- =============================================================================
-- Checking out sends an order to the shop first; the counter ticket (code and QR)
-- comes only once the owner approves it:
--   * shop_orders + shop_order_items: what a customer checked out, at the prices of
--     that moment. pending → approved (it has a ticket), rejected (with a reason), or
--     cancelled (by the customer, only while pending). Rejected and cancelled orders
--     put their items back in the cart;
--   * rpc('place_shop_order'): one kind of the cart (ready-made or designs) becomes a
--     pending order, and the owner and every staff account are notified. At most 3
--     wait at a time;
--   * rpc('update_shop_order'), rpc('cancel_shop_order'): the customer, while pending;
--   * rpc('approve_shop_order'), rpc('reject_shop_order'): the owner only;
--   * approving sets ready-made stock aside: the pieces leave the count and
--     counter_ticket_items.held remembers how many. They go back if the ticket is
--     cancelled or deleted, and turn into the sale when the counter charges it.
--
-- Safe for the site that is live now: it only adds tables, columns, and functions, and
-- the four functions it replaces do the same as before for a ticket that didn't come
-- from an approved order. Every statement is safe to run again.
-- Run after 20261031000000_order_money_in_sales.sql.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Orders waiting for the shop, and their lines
-- -----------------------------------------------------------------------------

create sequence if not exists public.shop_orders_number_seq start with 10001;

create table if not exists public.shop_orders (
  id             uuid primary key default gen_random_uuid(),
  order_number   text not null unique default 'SO-' || nextval('public.shop_orders_number_seq')::text,
  customer_id    uuid not null references public.profiles (id) on delete cascade,
  kind           text not null check (kind in ('ready', 'design')),
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  contact_phone  text not null,
  team_name      text check (char_length(team_name) <= 80),
  needed_by      date,
  roster         text check (char_length(roster) <= 1500),
  reject_reason  text,
  request_id     uuid not null,
  created_at     timestamptz not null default now(),
  decided_at     timestamptz,
  decided_by     uuid references public.profiles (id) on delete set null,
  unique (customer_id, request_id),
  check ((status = 'pending') = (decided_at is null)),
  check (status <> 'rejected' or reject_reason is not null)
);

comment on table public.shop_orders is 'A customer''s checkout, waiting for the owner. Approving it makes a counter ticket. Written only through functions.';
comment on column public.shop_orders.request_id is 'Set by the checkout page, so sending twice makes one order.';
comment on column public.shop_orders.decided_at is 'When it was approved, rejected, or cancelled.';
comment on column public.shop_orders.decided_by is 'The owner who approved or rejected it; empty when the customer cancelled.';

create index if not exists shop_orders_customer_idx on public.shop_orders (customer_id, created_at desc);
create index if not exists shop_orders_status_idx on public.shop_orders (status, created_at);
create index if not exists shop_orders_decided_by_idx on public.shop_orders (decided_by);

create table if not exists public.shop_order_items (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.shop_orders (id) on delete cascade,
  position      integer not null,
  variant_id    uuid references public.product_variants (id) on delete set null,
  product_name  text not null,
  size          text,
  color         text,
  unit_price    numeric(12, 2) not null check (unit_price >= 0),
  quantity      integer not null check (quantity between 1 and 99),
  unique (order_id, position)
);

comment on table public.shop_order_items is 'An order''s lines, with name, size, color, and price as they were at checkout.';

create index if not exists shop_order_items_variant_idx on public.shop_order_items (variant_id);

alter table public.counter_tickets
  add column if not exists shop_order_id uuid references public.shop_orders (id) on delete set null;
comment on column public.counter_tickets.shop_order_id is 'The approved order this ticket was made for. Empty on tickets made straight from a cart.';
create unique index if not exists counter_tickets_shop_order_id_key
  on public.counter_tickets (shop_order_id) where shop_order_id is not null;

alter table public.counter_ticket_items
  add column if not exists held integer not null default 0 check (held >= 0);
comment on column public.counter_ticket_items.held is 'Pieces set aside for this line: already taken off the stock count.';


-- -----------------------------------------------------------------------------
-- 2. Access: read only; every write goes through the functions below
-- -----------------------------------------------------------------------------

alter table public.shop_orders enable row level security;
alter table public.shop_order_items enable row level security;

revoke all on public.shop_orders, public.shop_order_items from anon;
revoke insert, update, delete, truncate on public.shop_orders, public.shop_order_items from authenticated;
grant select on public.shop_orders, public.shop_order_items to authenticated;
revoke all on sequence public.shop_orders_number_seq from anon, authenticated;

drop policy if exists "shop_orders: read own or staff" on public.shop_orders;
create policy "shop_orders: read own or staff"
  on public.shop_orders for select to authenticated
  using (customer_id = (select auth.uid()) or (select public.is_staff()));

drop policy if exists "shop_order_items: read with order" on public.shop_order_items;
create policy "shop_order_items: read with order"
  on public.shop_order_items for select to authenticated
  using (
    (select public.is_staff())
    or exists (select 1 from public.shop_orders o where o.id = order_id and o.customer_id = (select auth.uid()))
  );


-- -----------------------------------------------------------------------------
-- 3. Stock set aside for a ticket
-- -----------------------------------------------------------------------------
-- Logged as adjustments under the owner who approved the order, so a customer's account
-- never ends up in the stock history.

create or replace function private.hold_actor(p_ticket_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.id from public.profiles p where p.id = (select auth.uid()) and p.role in ('staff', 'owner')),
    (select o.decided_by from public.counter_tickets t join public.shop_orders o on o.id = t.shop_order_id where t.id = p_ticket_id),
    (select p.id from public.profiles p where p.role = 'owner' order by p.created_at limit 1)
  );
$$;

-- Takes a ready-made ticket's pieces off the count, at most what's there.
create or replace function private.hold_ticket_stock(p_ticket_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.hold_actor(p_ticket_id);
  v_line  record;
  v_stock integer;
  v_take  integer;
begin
  for v_line in
    select i.id, i.variant_id, i.quantity - i.held as short, t.code
    from public.counter_ticket_items i
    join public.counter_tickets t on t.id = i.ticket_id
    where i.ticket_id = p_ticket_id and t.kind = 'ready' and i.variant_id is not null and i.held < i.quantity
    order by i.variant_id
  loop
    select stock_quantity into v_stock from public.product_variants where id = v_line.variant_id for update;
    v_take := least(v_line.short, v_stock);
    if v_take > 0 then
      perform private.apply_stock_change(v_line.variant_id, -v_take, 'adjustment', 'Set aside for ticket ' || v_line.code, p_ticket_id, v_actor);
      update public.counter_ticket_items set held = held + v_take where id = v_line.id;
    end if;
  end loop;
end;
$$;

-- Puts what a ticket holds back on the count.
create or replace function private.release_ticket_stock(p_ticket_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.hold_actor(p_ticket_id);
  v_line  record;
begin
  for v_line in
    select i.id, i.variant_id, i.held, t.code
    from public.counter_ticket_items i
    join public.counter_tickets t on t.id = i.ticket_id
    where i.ticket_id = p_ticket_id and i.held > 0
    order by i.variant_id
  loop
    if v_line.variant_id is not null then
      perform private.apply_stock_change(v_line.variant_id, v_line.held, 'adjustment', 'No longer set aside for ticket ' || v_line.code, p_ticket_id, v_actor);
    end if;
    update public.counter_ticket_items set held = 0 where id = v_line.id;
  end loop;
end;
$$;

-- However a ticket ends without a sale, its pieces go back.
create or replace function private.release_stock_with_ticket()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.release_ticket_stock(old.id);
  if tg_op = 'DELETE' then
    return old;
  end if;
  return null;
end;
$$;

revoke execute on function private.hold_actor(uuid) from public, anon, authenticated;
revoke execute on function private.hold_ticket_stock(uuid) from public, anon, authenticated;
revoke execute on function private.release_ticket_stock(uuid) from public, anon, authenticated;
revoke execute on function private.release_stock_with_ticket() from public, anon, authenticated;

drop trigger if exists counter_tickets_release_on_close on public.counter_tickets;
create trigger counter_tickets_release_on_close
  after update of status on public.counter_tickets
  for each row
  when (old.status = 'open' and new.status in ('cancelled', 'replaced'))
  execute function private.release_stock_with_ticket();

drop trigger if exists counter_tickets_release_on_delete on public.counter_tickets;
create trigger counter_tickets_release_on_delete
  before delete on public.counter_tickets
  for each row
  execute function private.release_stock_with_ticket();


-- -----------------------------------------------------------------------------
-- 4. Checkout details, checked the same way when placing and when editing
-- -----------------------------------------------------------------------------

create or replace function private.clean_phone(p_phone text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_phone  text := btrim(regexp_replace(coalesce(p_phone, ''), '\s+', ' ', 'g'));
  v_digits integer := length(regexp_replace(v_phone, '\D', '', 'g'));
begin
  if v_phone !~ '^[+0-9][0-9 ()-]*$' or v_digits not between 7 and 15 then
    raise exception 'A phone number the shop can call is needed.' using errcode = '22023', detail = 'phone';
  end if;
  return v_phone;
end;
$$;

revoke execute on function private.clean_phone(text) from public, anon, authenticated;

-- Puts an order's lines back in its customer's cart, on top of what's there.
create or replace function private.shop_order_to_cart(p_order_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.cart_items (customer_id, variant_id, quantity)
  select o.customer_id, i.variant_id, least(sum(i.quantity), 99)
  from public.shop_order_items i
  join public.shop_orders o on o.id = i.order_id
  where i.order_id = p_order_id and i.variant_id is not null
  group by o.customer_id, i.variant_id
  on conflict (customer_id, variant_id)
  do update set quantity = least(public.cart_items.quantity + excluded.quantity, 99);
$$;

revoke execute on function private.shop_order_to_cart(uuid) from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 5. rpc('place_shop_order'): one kind of the cart goes to the shop; returns the order's id
-- -----------------------------------------------------------------------------
-- p_total is the total the customer saw. If a price or the stock moved since, nothing is
-- sent, so they always agree to what they pay. Refusals carry DETAIL: 'phone', 'needed_by',
-- 'waiting' (3 already pending), 'empty', or 'changed'.

create or replace function public.place_shop_order(
  p_kind       text,
  p_phone      text,
  p_team       text,
  p_needed_by  date,
  p_roster     text,
  p_total      numeric,
  p_request_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_design  boolean := p_kind = 'design';
  v_phone   text;
  v_team    text := nullif(left(btrim(regexp_replace(coalesce(p_team, ''), '\s+', ' ', 'g')), 80), '');
  v_roster  text := nullif(left(btrim(coalesce(p_roster, '')), 1500), '');
  v_profile public.profiles;
  v_order   public.shop_orders;
  v_total   numeric;
  v_pieces  integer;
begin
  if v_uid is null or public.current_user_role() is distinct from 'customer' then
    raise exception 'Only customer accounts can order.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('ready', 'design') then
    raise exception 'An order is for ready-made items or for designs.' using errcode = '22023';
  end if;
  if p_request_id is null then
    raise exception 'The order needs a request id.' using errcode = '22023';
  end if;

  -- One checkout at a time per customer: two taps at once wait their turn here.
  select * into v_profile from public.profiles where id = v_uid for update;

  -- The same checkout sent again: hand back the order it made.
  select * into v_order from public.shop_orders where customer_id = v_uid and request_id = p_request_id;
  if found then
    return v_order.id;
  end if;

  v_phone := private.clean_phone(p_phone);
  if v_design and p_needed_by is not null and p_needed_by < (now() at time zone 'Asia/Manila')::date then
    raise exception 'That date has already passed.' using errcode = '22023', detail = 'needed_by';
  end if;
  if (select count(*) from public.shop_orders where customer_id = v_uid and status = 'pending') >= 3 then
    raise exception 'Three orders are already waiting for the shop.' using errcode = 'P0001', detail = 'waiting';
  end if;

  insert into public.shop_orders (customer_id, kind, contact_phone, team_name, needed_by, roster, request_id)
  values (
    v_uid, p_kind, v_phone,
    case when v_design then v_team end,
    case when v_design then p_needed_by end,
    case when v_design then v_roster end,
    p_request_id
  )
  returning * into v_order;

  insert into public.shop_order_items (order_id, position, variant_id, product_name, size, color, unit_price, quantity)
  select v_order.id,
         row_number() over (order by c.created_at, c.variant_id),
         c.variant_id, p.name, v.size, v.color, v.price,
         case when v_design then c.quantity else least(c.quantity, v.stock_quantity) end
  from public.cart_items c
  join public.product_variants v on v.id = c.variant_id
  join public.products p on p.id = v.product_id
  where c.customer_id = v_uid and v.is_active and p.is_active
    and coalesce(p.made_to_order, false) = v_design
    and (v_design or v.stock_quantity > 0);

  select sum(quantity * unit_price), sum(quantity) into v_total, v_pieces
  from public.shop_order_items where order_id = v_order.id;
  if v_pieces is null then
    raise exception 'Nothing in your cart can be ordered right now.' using errcode = 'P0001', detail = 'empty';
  end if;
  if p_total is null or round(p_total, 2) <> round(v_total, 2) then
    raise exception 'A price or the stock changed.' using errcode = 'P0001', detail = 'changed';
  end if;

  -- What was ordered leaves the cart; everything else stays.
  delete from public.cart_items c
  where c.customer_id = v_uid
    and c.variant_id in (select i.variant_id from public.shop_order_items i where i.order_id = v_order.id);

  -- The first number a customer gives becomes the one on their account.
  if nullif(btrim(coalesce(v_profile.phone, '')), '') is null then
    update public.profiles set phone = v_phone where id = v_uid;
  end if;

  perform private.notify_staff(
    'New order to approve',
    v_order.order_number || ' from ' || coalesce(nullif(btrim(v_profile.full_name), ''), '@' || v_profile.username)
      || ': ' || v_pieces || case when v_pieces = 1 then ' piece' else ' pieces' end
      || ', ₱' || to_char(v_total, 'FM999,999,990.00') || '.',
    'shop_order',
    v_order.id
  );

  return v_order.id;
end;
$$;

comment on function public.place_shop_order(text, text, text, date, text, numeric, uuid) is
  'Customer: sends the cart''s ready-made or design lines to the shop as a pending order and notifies staff. Idempotent on p_request_id.';


-- -----------------------------------------------------------------------------
-- 6. The customer, while the order is pending: change the details, or cancel
-- -----------------------------------------------------------------------------
-- Refusals carry DETAIL 'closed' once the shop (or the customer) has decided.

create or replace function public.update_shop_order(
  p_order_id  uuid,
  p_phone     text,
  p_team      text,
  p_needed_by date,
  p_roster    text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_order public.shop_orders;
begin
  select * into v_order from public.shop_orders where id = p_order_id and customer_id = v_uid for update;
  if v_uid is null or not found then
    raise exception 'That order doesn''t exist.' using errcode = 'P0002';
  end if;
  if v_order.status <> 'pending' then
    raise exception 'This order can''t be changed anymore.' using errcode = 'P0001', detail = 'closed';
  end if;
  -- A date that passed while the order waited can stay; a new one has to be ahead.
  if v_order.kind = 'design' and p_needed_by is distinct from v_order.needed_by
     and p_needed_by < (now() at time zone 'Asia/Manila')::date then
    raise exception 'That date has already passed.' using errcode = '22023', detail = 'needed_by';
  end if;

  update public.shop_orders
  set contact_phone = private.clean_phone(p_phone),
      team_name = case when kind = 'design' then nullif(left(btrim(regexp_replace(coalesce(p_team, ''), '\s+', ' ', 'g')), 80), '') end,
      needed_by = case when kind = 'design' then p_needed_by end,
      roster    = case when kind = 'design' then nullif(left(btrim(coalesce(p_roster, '')), 1500), '') end
  where id = v_order.id;
end;
$$;

comment on function public.update_shop_order(uuid, text, text, date, text) is
  'Customer: changes the phone number and team details on their own pending order.';

create or replace function public.cancel_shop_order(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_order public.shop_orders;
begin
  select * into v_order from public.shop_orders where id = p_order_id and customer_id = v_uid for update;
  if v_uid is null or not found then
    raise exception 'That order doesn''t exist.' using errcode = 'P0002';
  end if;
  if v_order.status <> 'pending' then
    raise exception 'This order can''t be cancelled anymore.' using errcode = 'P0001', detail = 'closed';
  end if;

  update public.shop_orders set status = 'cancelled', decided_at = now() where id = v_order.id;
  perform private.shop_order_to_cart(v_order.id);
  perform private.notify_staff(
    'Order cancelled',
    v_order.order_number || ' was cancelled by the customer before it was approved.',
    'shop_order',
    v_order.id
  );
end;
$$;

comment on function public.cancel_shop_order(uuid) is
  'Customer: cancels their own pending order; its items go back to the cart.';


-- -----------------------------------------------------------------------------
-- 7. The owner: approve or reject
-- -----------------------------------------------------------------------------
-- Refusals carry DETAIL 'state:<status>' when it was already decided, or 'unavailable' with
-- the items the shop can't supply in the message (the whole order is then rejected).

create or replace function public.approve_shop_order(p_order_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid     uuid := (select auth.uid());
  v_order   public.shop_orders;
  v_missing text;
  v_ticket  uuid;
  v_code    text;
  v_total   numeric;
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

  select sum(quantity * unit_price) into v_total from public.shop_order_items where order_id = v_order.id;
  insert into public.notifications (user_id, title, message, type, reference_id)
  values (
    v_order.customer_id,
    'Order approved',
    'Your ticket is ' || v_code || '. Pay at least ₱' || to_char(ceil(v_total / 2), 'FM999,999,990')
      || ' of ₱' || to_char(v_total, 'FM999,999,990.00') || ' at the shop by '
      || to_char(v_until at time zone 'Asia/Manila', 'Mon FMDD, FMHH12:MI AM') || '.',
    'ticket',
    v_ticket
  );

  return v_code;
end;
$$;

comment on function public.approve_shop_order(uuid) is
  'Owner: approves a pending order, makes its counter ticket (5 days to pay at least half), sets ready-made stock aside, and tells the customer. Returns the code.';

create or replace function public.reject_shop_order(p_order_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_order  public.shop_orders;
  v_reason text := left(btrim(coalesce(p_reason, '')), 500);
begin
  if v_uid is null or not public.is_owner() then
    raise exception 'Only the owner can reject orders.' using errcode = '42501';
  end if;
  if length(v_reason) < 3 then
    raise exception 'Give the customer a reason.' using errcode = '22023', detail = 'reason';
  end if;
  select * into v_order from public.shop_orders where id = p_order_id for update;
  if not found then
    raise exception 'That order doesn''t exist.' using errcode = 'P0002';
  end if;
  if v_order.status <> 'pending' then
    raise exception 'This order is already %.', v_order.status using errcode = 'P0001', detail = 'state:' || v_order.status;
  end if;

  update public.shop_orders
  set status = 'rejected', reject_reason = v_reason, decided_at = now(), decided_by = v_uid
  where id = v_order.id;
  perform private.shop_order_to_cart(v_order.id);

  insert into public.notifications (user_id, title, message, type, reference_id)
  values (
    v_order.customer_id,
    'Order not approved',
    v_order.order_number || ': ' || rtrim(v_reason, '. ') || '. Its items are back in your cart.',
    'shop_order',
    v_order.id
  );
end;
$$;

comment on function public.reject_shop_order(uuid, text) is
  'Owner: rejects a pending order with a reason the customer sees; its items go back to the cart.';

revoke execute on function public.place_shop_order(text, text, text, date, text, numeric, uuid) from public, anon;
revoke execute on function public.update_shop_order(uuid, text, text, date, text) from public, anon;
revoke execute on function public.cancel_shop_order(uuid) from public, anon;
revoke execute on function public.approve_shop_order(uuid) from public, anon;
revoke execute on function public.reject_shop_order(uuid, text) from public, anon;
grant execute on function public.place_shop_order(text, text, text, date, text, numeric, uuid) to authenticated;
grant execute on function public.update_shop_order(uuid, text, text, date, text) to authenticated;
grant execute on function public.cancel_shop_order(uuid) to authenticated;
grant execute on function public.approve_shop_order(uuid) to authenticated;
grant execute on function public.reject_shop_order(uuid, text) to authenticated;


-- -----------------------------------------------------------------------------
-- 8. An approved order's ticket is settled: no folding, editing, or taking it back
-- -----------------------------------------------------------------------------
-- The same functions as before, plus the lines marked "approved order".

create or replace function public.create_counter_ticket(p_kind text default 'ready')
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_design boolean := p_kind = 'design';
  v_open   public.counter_tickets;
  v_kept   public.counter_tickets;
  v_ticket uuid;
  v_code   text;
begin
  if v_uid is null or public.current_user_role() is distinct from 'customer' then
    raise exception 'Only customer accounts make counter tickets.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('ready', 'design') then
    raise exception 'A ticket is for ready-made items or for designs.' using errcode = '22023';
  end if;

  -- One ticket of each kind at a time per customer: two taps at once wait their turn here.
  perform 1 from public.profiles where id = v_uid for update;

  -- Something of this kind has to be in the cart; otherwise an open ticket would only
  -- be swapped for the same items under a new code.
  if not exists (
    select 1
    from public.cart_items c
    join public.product_variants v on v.id = c.variant_id
    join public.products p on p.id = v.product_id
    where c.customer_id = v_uid and v.is_active and p.is_active
      and coalesce(p.made_to_order, false) = v_design
      and (v_design or v.stock_quantity > 0)
  ) then
    raise exception '%', case when v_design then 'There are no designs in your cart.' else 'Nothing in your cart can be bought right now.' end
      using errcode = 'P0001', detail = 'empty';
  end if;

  -- An open ticket of this kind that hasn't expired folds into the new one. A design
  -- ticket's team details carry over (the newest one's, if somehow there are two).
  for v_open in
    select * from public.counter_tickets
    where customer_id = v_uid and kind = p_kind and status = 'open' and expires_at > now()
      and shop_order_id is null -- approved order: its ticket stays as it is
    order by created_at
  loop
    v_kept := v_open;
    perform private.ticket_back_to_cart(v_open.id, 'replaced');
  end loop;

  v_code := private.new_ticket_code();
  insert into public.counter_tickets (code, customer_id, kind, team_name, needed_by, roster)
  values (
    v_code, v_uid, p_kind,
    case when v_design then v_kept.team_name end,
    case when v_design and v_kept.needed_by >= (now() at time zone 'Asia/Manila')::date then v_kept.needed_by end,
    case when v_design then v_kept.roster end
  )
  returning id into v_ticket;

  -- Designs list by design, style, and size order as the cart has them; ready-made by when added.
  insert into public.counter_ticket_items (ticket_id, position, variant_id, product_name, size, color, unit_price, quantity)
  select v_ticket,
         row_number() over (order by c.created_at, c.variant_id),
         c.variant_id, p.name, v.size, v.color, v.price,
         case when v_design then c.quantity else least(c.quantity, v.stock_quantity) end
  from public.cart_items c
  join public.product_variants v on v.id = c.variant_id
  join public.products p on p.id = v.product_id
  where c.customer_id = v_uid and v.is_active and p.is_active
    and coalesce(p.made_to_order, false) = v_design
    and (v_design or v.stock_quantity > 0);

  -- The lines that went into the ticket leave the cart; everything else stays.
  delete from public.cart_items c
  where c.customer_id = v_uid
    and c.variant_id in (select i.variant_id from public.counter_ticket_items i where i.ticket_id = v_ticket);

  return v_code;
end;
$$;

create or replace function public.return_counter_ticket(p_ticket_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_ticket public.counter_tickets;
begin
  if v_uid is null or public.current_user_role() is distinct from 'customer' then
    raise exception 'Only customer accounts have counter tickets.' using errcode = '42501';
  end if;

  select * into v_ticket
  from public.counter_tickets
  where id = p_ticket_id and customer_id = v_uid
  for update;

  if not found then
    raise exception 'That ticket doesn''t exist.' using errcode = 'P0002';
  end if;
  if v_ticket.status <> 'open' then
    raise exception 'This ticket is already closed.' using errcode = 'P0001', detail = 'closed';
  end if;
  -- approved order: it can't be taken back while its time to pay runs; once that's over, it can.
  if v_ticket.shop_order_id is not null and v_ticket.expires_at > now() then
    raise exception 'The shop already approved this order.' using errcode = 'P0001', detail = 'approved';
  end if;

  perform private.ticket_back_to_cart(p_ticket_id, 'cancelled');
end;
$$;

create or replace function public.set_ticket_details(
  p_ticket_id uuid,
  p_team      text,
  p_needed_by date,
  p_roster    text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_ticket public.counter_tickets;
  v_team   text := nullif(left(btrim(regexp_replace(coalesce(p_team, ''), '\s+', ' ', 'g')), 80), '');
  v_roster text := nullif(left(btrim(coalesce(p_roster, '')), 1500), '');
begin
  if v_uid is null or public.current_user_role() is distinct from 'customer' then
    raise exception 'Only customer accounts have counter tickets.' using errcode = '42501';
  end if;

  select * into v_ticket
  from public.counter_tickets
  where id = p_ticket_id and customer_id = v_uid
  for update;
  if not found then
    raise exception 'That ticket doesn''t exist.' using errcode = 'P0002';
  end if;
  if v_ticket.kind <> 'design' then
    raise exception 'Only design tickets have team details.' using errcode = 'P0001', detail = 'kind';
  end if;
  if v_ticket.status <> 'open' or v_ticket.expires_at <= now() then
    raise exception 'This ticket can''t be changed anymore.' using errcode = 'P0001', detail = 'closed';
  end if;
  -- approved order: the owner approved these details.
  if v_ticket.shop_order_id is not null then
    raise exception 'The shop already approved this order.' using errcode = 'P0001', detail = 'approved';
  end if;
  if p_needed_by is not null and p_needed_by < (now() at time zone 'Asia/Manila')::date then
    raise exception 'That date has already passed.' using errcode = '22023', detail = 'needed_by';
  end if;

  update public.counter_tickets
  set team_name = v_team, needed_by = p_needed_by, roster = v_roster
  where id = v_ticket.id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 9. The counter sells what was set aside
-- -----------------------------------------------------------------------------
-- As in 20261027000000_design_tickets.sql, plus: the pieces held for the ticket go back on
-- the count just before the sale takes them, all in one step, so nobody else can get them
-- in between and they're never counted twice.

create or replace function public.create_ticket_sale(
  p_ticket_id  uuid,
  p_items      jsonb,
  p_payments   jsonb,
  p_request_id uuid default null
)
returns public.sales
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_ticket public.counter_tickets;
  v_sale   public.sales;
begin
  if v_uid is null or not public.is_staff() then
    raise exception 'Only staff or owners can record sales' using errcode = '42501';
  end if;

  select * into v_ticket from public.counter_tickets where id = p_ticket_id for update;
  if not found then
    raise exception 'That ticket doesn''t exist.' using errcode = 'P0001', detail = 'ticket:missing';
  end if;
  if v_ticket.kind = 'design' then
    raise exception 'This is a design ticket. It''s taken as an order on the Designs tab.' using errcode = 'P0001', detail = 'ticket:design';
  end if;

  -- A retried Charge for a ticket this same sale already paid: hand back that sale.
  if v_ticket.status = 'paid' and p_request_id is not null then
    select * into v_sale from public.sales where id = v_ticket.sale_id and request_id = p_request_id;
    if found then
      return v_sale;
    end if;
  end if;

  if v_ticket.status <> 'open' then
    raise exception 'This ticket is %.', case v_ticket.status when 'paid' then 'already paid' else v_ticket.status end
      using errcode = 'P0001', detail = 'ticket:' || v_ticket.status;
  end if;
  if v_ticket.expires_at <= now() then
    raise exception 'This ticket expired.' using errcode = 'P0001', detail = 'ticket:expired';
  end if;

  perform private.release_ticket_stock(v_ticket.id); -- approved order
  v_sale := public.create_pos_sale(p_items, p_payments, p_request_id);

  update public.counter_tickets
  set status = 'paid', closed_at = now(), sale_id = v_sale.id
  where id = v_ticket.id;

  insert into public.notifications (user_id, title, message, type, reference_id)
  values (
    v_ticket.customer_id,
    'Ticket ' || v_ticket.code || ' paid',
    'Paid ₱' || to_char(v_sale.subtotal, 'FM999,999,990.00') || ' at the counter. Your receipt is on the ticket.',
    'ticket',
    v_ticket.id
  );

  return v_sale;
end;
$$;

-- A voided sale reopens its ticket (20261025000000_ticket_sales.sql); an approved order's
-- pieces, which the void just put back, are set aside again while there's time left to pay.
create or replace function private.reopen_ticket_on_void()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket public.counter_tickets;
begin
  update public.counter_tickets
  set status = 'open', closed_at = null, sale_id = null
  where sale_id = new.id and status = 'paid'
  returning * into v_ticket;

  if found then
    if v_ticket.shop_order_id is not null and v_ticket.expires_at > now() then
      perform private.hold_ticket_stock(v_ticket.id);
    end if;
    insert into public.notifications (user_id, title, message, type, reference_id)
    values (
      v_ticket.customer_id,
      'Ticket ' || v_ticket.code || ' is open again',
      case when v_ticket.expires_at > now()
        then 'The shop undid the sale, so nothing was charged. The ticket works at the counter until '
             || to_char(v_ticket.expires_at at time zone 'Asia/Manila', 'Mon FMDD, FMHH12:MI AM') || '.'
        else 'The shop undid the sale, so nothing was charged. The ticket has expired; put its items back in your cart to make a new one.'
      end,
      'ticket',
      v_ticket.id
    );
  end if;
  return new;
end;
$$;


-- -----------------------------------------------------------------------------
-- 10. Realtime: new orders reach the shop, and decisions reach the customer, on screen
-- -----------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'shop_orders'
     ) then
    alter publication supabase_realtime add table public.shop_orders;
  end if;
end;
$$;

-- Lets the app see the new functions right away.
notify pgrst, 'reload schema';

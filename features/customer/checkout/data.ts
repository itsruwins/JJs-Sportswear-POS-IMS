import type { SupabaseClient } from "@supabase/supabase-js";
import type { ShopOrderKind, ShopOrderLine, ShopOrderStatus } from "@/features/shared/orders/model";

// The customer's own shop orders (RLS). Lines keep the name, size, color, and price from checkout.

export type MyShopOrder = {
  id: string;
  number: string;
  kind: ShopOrderKind;
  status: ShopOrderStatus;
  phone: string;
  team: string | null;
  neededBy: string | null;
  roster: string | null;
  rejectReason: string | null;
  createdAt: string;
  decidedAt: string | null;
  lines: ShopOrderLine[];
  /** The ticket it got when the shop approved it. */
  ticketCode: string | null;
};

type Row = {
  id: string;
  order_number: string;
  kind: ShopOrderKind;
  status: ShopOrderStatus;
  contact_phone: string;
  team_name: string | null;
  needed_by: string | null;
  roster: string | null;
  reject_reason: string | null;
  created_at: string;
  decided_at: string | null;
  shop_order_items: { position: number; product_name: string; size: string | null; color: string | null; unit_price: number | string; quantity: number }[] | null;
  // One ticket per order (a unique link), which PostgREST may return either way.
  counter_tickets: { code: string } | { code: string }[] | null;
};

const SELECT =
  "id, order_number, kind, status, contact_phone, team_name, needed_by, roster, reject_reason, created_at, decided_at, shop_order_items (position, product_name, size, color, unit_price, quantity), counter_tickets (code)";

/** The tables aren't there until the order approval migration runs. */
export const shopOrdersMissing = (e: { code?: string } | null) => e?.code === "PGRST205" || e?.code === "42P01" || e?.code === "PGRST200";

function toOrder(r: Row): MyShopOrder {
  const ticket = Array.isArray(r.counter_tickets) ? r.counter_tickets[0] : r.counter_tickets;
  return {
    id: r.id,
    number: r.order_number,
    kind: r.kind,
    status: r.status,
    phone: r.contact_phone,
    team: r.team_name,
    neededBy: r.needed_by,
    roster: r.roster,
    rejectReason: r.reject_reason,
    createdAt: r.created_at,
    decidedAt: r.decided_at,
    lines: [...(r.shop_order_items ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((i) => ({ name: i.product_name, size: i.size, color: i.color, price: Number(i.unit_price), quantity: i.quantity })),
    ticketCode: ticket?.code ?? null,
  };
}

/** Orders still waiting and ones that didn't go through, newest first. An approved one is followed through its ticket. */
export async function fetchMyShopOrders(supabase: SupabaseClient, customerId: string) {
  const { data, error } = await supabase
    .from("shop_orders")
    .select(SELECT)
    .eq("customer_id", customerId)
    .neq("status", "approved")
    .order("created_at", { ascending: false })
    .limit(50)
    .returns<Row[]>();
  return { orders: (data ?? []).map(toOrder), error, missing: shopOrdersMissing(error) };
}

export async function fetchMyShopOrder(supabase: SupabaseClient, customerId: string, id: string) {
  const { data, error } = await supabase.from("shop_orders").select(SELECT).eq("customer_id", customerId).eq("id", id).maybeSingle<Row>();
  return { order: data ? toOrder(data) : null, error };
}

/** How many of the customer's orders are waiting for the shop; `missing` before the migration runs. */
export async function fetchWaitingCount(supabase: SupabaseClient, customerId: string) {
  const { data, error } = await supabase.from("shop_orders").select("id").eq("customer_id", customerId).eq("status", "pending").limit(20);
  return { waiting: data?.length ?? 0, missing: shopOrdersMissing(error) };
}

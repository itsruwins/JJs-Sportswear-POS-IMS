import type { SupabaseClient } from "@supabase/supabase-js";
import type { ShopOrderKind, ShopOrderLine, ShopOrderStatus } from "@/features/shared/orders/model";
import type { OrderView } from "@/features/admin/orders/data";

// Orders customers checked out, for the owner to approve or reject (staff can read them).

type Person = { id: string; username: string; full_name: string | null; email?: string | null; avatar_url?: string | null };

export type ShopOrderSummary = {
  id: string;
  number: string;
  kind: ShopOrderKind;
  status: ShopOrderStatus;
  createdAt: string;
  customer: Person | null;
  phone: string;
  team: string | null;
  neededBy: string | null;
  lines: ShopOrderLine[];
  /** The ticket approving it made. */
  ticket: { code: string; status: string; expiresAt: string; /** The order it's followed on, since the deadlines update. */ orderId: string | null } | null;
};

export type ApprovalLine = ShopOrderLine & {
  productId: string | null;
  image: string | null;
  /** Why the shop can't supply it right now, or null when it can. */
  problem: string | null;
  /** Ready-made: pieces in stock now. */
  stock: number | null;
};

export type ShopOrder = Omit<ShopOrderSummary, "lines"> & {
  roster: string | null;
  rejectReason: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  lines: ApprovalLine[];
};

type TicketRow = { code: string; status: string; expires_at: string; custom_order_id: string | null };
type ItemRow = { position: number; product_name: string; size: string | null; color: string | null; unit_price: number | string; quantity: number };
type Row = {
  id: string;
  order_number: string;
  kind: ShopOrderKind;
  status: ShopOrderStatus;
  contact_phone: string;
  team_name: string | null;
  needed_by: string | null;
  created_at: string;
  customer: Person | null;
  shop_order_items: ItemRow[] | null;
  counter_tickets: TicketRow | TicketRow[] | null;
};
type DetailItem = ItemRow & {
  variant: {
    stock_quantity: number;
    is_active: boolean;
    product: { id: string; is_active: boolean; product_images: { image_url: string; is_primary: boolean; created_at: string }[] | null } | null;
  } | null;
};
type DetailRow = Omit<Row, "shop_order_items"> & {
  roster: string | null;
  reject_reason: string | null;
  decided_at: string | null;
  decider: { username: string; full_name: string | null } | null;
  shop_order_items: DetailItem[] | null;
};

const BASE = "id, order_number, kind, status, contact_phone, team_name, needed_by, created_at, counter_tickets (code, status, expires_at, custom_order_id)";
const ITEM = "position, product_name, size, color, unit_price, quantity";
const LIST = `${BASE}, customer:profiles!shop_orders_customer_id_fkey (id, username, full_name), shop_order_items (${ITEM})`;
const LIMIT = 100;

const missing = (e: { code?: string } | null) => e?.code === "PGRST205" || e?.code === "42P01" || e?.code === "PGRST200";
const ticketOf = (t: Row["counter_tickets"]) => {
  const one = Array.isArray(t) ? t[0] : t;
  return one ? { code: one.code, status: one.status, expiresAt: one.expires_at, orderId: one.custom_order_id } : null;
};
const toLine = (i: ItemRow): ShopOrderLine => ({ name: i.product_name, size: i.size, color: i.color, price: Number(i.unit_price), quantity: i.quantity });

function toSummary(r: Row): ShopOrderSummary {
  return {
    id: r.id,
    number: r.order_number,
    kind: r.kind,
    status: r.status,
    createdAt: r.created_at,
    customer: r.customer,
    phone: r.contact_phone,
    team: r.team_name,
    neededBy: r.needed_by,
    lines: [...(r.shop_order_items ?? [])].sort((a, b) => a.position - b.position).map(toLine),
    ticket: ticketOf(r.counter_tickets),
  };
}

/** Which shop orders belong on each tab of the Orders page. An approved one is on the list as its order, so only ones without an order show here. */
const ON_TAB: Partial<Record<OrderView, ShopOrderStatus[]>> = {
  open: ["pending", "approved"],
  pending: ["pending"],
  accepted: ["approved"],
  closed: ["rejected", "cancelled"],
  all: ["pending", "approved", "rejected", "cancelled"],
};

/** The tab's shop orders, plus how many wait for an answer, are approved with an open ticket, and are closed. */
export async function fetchShopOrders(supabase: SupabaseClient, view: OrderView) {
  const none = { orders: [] as ShopOrderSummary[], counts: { pending: 0, approved: 0, closed: 0, all: 0 }, migrated: true, error: null as { code?: string } | null };
  const statuses = ON_TAB[view] ?? [];
  // Approved orders whose ticket was already charged or taken as an order are followed there instead.
  const waitingToPay = (status: ShopOrderStatus) => {
    const q = supabase.from("shop_orders").select(`${LIST}, open:counter_tickets!inner (status)`).eq("status", status).is("open.custom_order_id", null);
    return (view === "all" ? q : q.eq("open.status", "open")).order("created_at", { ascending: false }).limit(LIMIT).returns<Row[]>();
  };
  const byStatus = (status: ShopOrderStatus) => supabase.from("shop_orders").select(LIST).eq("status", status).order("created_at", { ascending: false }).limit(LIMIT).returns<Row[]>();
  const count = (list: ShopOrderStatus[]) => supabase.from("shop_orders").select("id", { count: "exact", head: true }).in("status", list);
  const [lists, pending, approved, closed, alone] = await Promise.all([
    Promise.all(statuses.map((s) => (s === "approved" ? waitingToPay(s) : byStatus(s)))),
    count(["pending"]),
    supabase.from("shop_orders").select("id, open:counter_tickets!inner (status)", { count: "exact", head: true }).eq("status", "approved").eq("open.status", "open"),
    count(["rejected", "cancelled"]),
    supabase.from("shop_orders").select("id, open:counter_tickets!inner (status)", { count: "exact", head: true }).eq("status", "approved").is("open.custom_order_id", null),
  ]);
  const error = lists.find((l) => l.error)?.error ?? pending.error;
  // Head requests can fail without a code, so a list-less tab asks again for the reason.
  if (error) {
    const probe = error.code ? error : (await supabase.from("shop_orders").select("id").limit(1)).error;
    return missing(probe) ? { ...none, migrated: false } : { ...none, error: probe ?? error };
  }
  return {
    orders: lists.flatMap((l) => (l.data ?? []).map(toSummary)),
    counts: { pending: pending.count ?? 0, approved: approved.count ?? 0, closed: closed.count ?? 0, all: (pending.count ?? 0) + (closed.count ?? 0) + (alone.count ?? 0) },
    migrated: true,
    error: null,
  };
}

/** One order with each line against today's catalog and stock. */
export async function fetchShopOrder(supabase: SupabaseClient, id: string): Promise<{ order: ShopOrder | null; error: { code?: string } | null; migrated: boolean }> {
  const { data: r, error } = await supabase
    .from("shop_orders")
    .select(
      `${BASE}, roster, reject_reason, decided_at,
       customer:profiles!shop_orders_customer_id_fkey (id, username, full_name, email, avatar_url),
       decider:profiles!shop_orders_decided_by_fkey (username, full_name),
       shop_order_items (${ITEM}, variant:product_variants (stock_quantity, is_active, product:products (id, is_active, product_images (image_url, is_primary, created_at))))`,
    )
    .eq("id", id)
    .maybeSingle<DetailRow>();
  if (error || !r) return { order: null, error, migrated: !missing(error) };
  const lines = [...(r.shop_order_items ?? [])]
    .sort((a, b) => a.position - b.position)
    .map((i): ApprovalLine => {
      const v = i.variant;
      const sold = !!v && v.is_active && !!v.product?.is_active;
      const stock = r.kind === "ready" && v ? v.stock_quantity : null;
      const photos = [...(v?.product?.product_images ?? [])].sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || a.created_at.localeCompare(b.created_at));
      return {
        ...toLine(i),
        productId: v?.product?.id ?? null,
        image: photos[0]?.image_url ?? null,
        stock,
        problem: !sold ? "No longer sold" : stock !== null && stock < i.quantity ? (stock <= 0 ? "Sold out" : `Only ${stock} left`) : null,
      };
    });
  return {
    order: {
      ...toSummary(r),
      lines,
      roster: r.roster,
      rejectReason: r.reject_reason,
      decidedAt: r.decided_at,
      decidedBy: r.decider ? r.decider.full_name?.trim() || `@${r.decider.username}` : null,
    },
    error: null,
    migrated: true,
  };
}

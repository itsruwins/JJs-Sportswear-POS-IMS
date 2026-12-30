import type { SupabaseClient } from "@supabase/supabase-js";
import { deadlineOf, type Deadline, type OrderKind, type ShopOrderLine } from "@/features/shared/orders/model";
import { pricingOf, type Pricing } from "@/features/shared/orders/pricing";
import { moneyOf, type MyPayment, type OrderLine, type OrderStatus, type ReferenceImage, type Step } from "./model";

/** The file to run in Supabase for request fields, images, and editing. */
export const REQUESTS_MIGRATION = "supabase/migrations/20261013000000_customer_order_requests.sql";

/** Reference image links last a working day, so an open page keeps showing them. */
const SIGNED_FOR = 6 * 60 * 60;

// The request columns arrive with REQUESTS_MIGRATION; until it runs, Postgres answers 42703.
const missingColumn = (e: { code?: string } | null) => e?.code === "42703" || e?.code === "PGRST204";

/** Whether the request migration has run (its columns are there). */
export async function requestsReady(supabase: SupabaseClient) {
  const { error } = await supabase.from("custom_orders").select("team_name", { head: true, count: "exact" }).limit(1);
  return !missingColumn(error);
}

export type MyOrderSummary = {
  id: string;
  order_number: string;
  status: OrderStatus;
  description: string | null;
  team_name: string | null;
  needed_by: string | null;
  total_price: number | null;
  created_at: string;
  garments: string[];
  pieces: number;
  /** Verified and waiting money, for the "pay now" pill. */
  paid: number;
  waiting: number;
} & OrderRules;

/** What an order follows since the deadlines update. Before it, or on older orders: a request without a deadline. */
type OrderRules = {
  /** Checked out from the cart, not a custom request. */
  shop: boolean;
  kind: OrderKind;
  deadline: Deadline | null;
};
type RulesRow = { kind: OrderKind; created_via: string; pay_by: string | null; pay_left: string | null };
const RULES = "kind, created_via, pay_by, pay_left";
const rulesOf = (r: RulesRow | null | undefined): OrderRules => ({
  shop: r?.created_via === "shop",
  kind: r?.kind ?? "made",
  deadline: r ? deadlineOf(r) : null,
});

/** The signed-in customer's orders, newest first (RLS limits the read to their own and their tickets' orders). */
export async function fetchMyOrders(supabase: SupabaseClient) {
  const run = (full: boolean) =>
    supabase
      .from("custom_orders")
      .select(
        `id, order_number, status, description, total_price, created_at,${full ? " team_name, needed_by," : ""} custom_order_items (garment, quantity), payments (amount, status)`,
      )
      // Their own orders: a counter order made from their design ticket is followed on the ticket instead.
      .not("customer_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(200);
  // Read apart, so the list still loads before the deadlines update runs.
  const [first, rulesRes] = await Promise.all([
    run(true),
    supabase
      .from("custom_orders")
      .select(`id, ${RULES}`)
      .not("customer_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(200)
      .returns<(RulesRow & { id: string })[]>(),
  ]);
  let res = first;
  const migrated = !missingColumn(res.error);
  if (!migrated) res = await run(false);
  const rules = new Map((rulesRes.data ?? []).map((r) => [r.id, r]));

  type Row = Omit<MyOrderSummary, keyof OrderRules | "garments" | "pieces" | "team_name" | "needed_by" | "total_price"> & {
    team_name?: string | null;
    needed_by?: string | null;
    total_price: number | string | null;
    custom_order_items: { garment: string; quantity: number }[] | null;
    payments: { amount: number | string; status: MyPayment["status"] }[] | null;
  };
  const orders: MyOrderSummary[] = ((res.data ?? []) as unknown as Row[]).map((r) => ({
    id: r.id,
    order_number: r.order_number,
    status: r.status,
    description: r.description,
    team_name: r.team_name ?? null,
    needed_by: r.needed_by ?? null,
    total_price: r.total_price === null ? null : Number(r.total_price),
    created_at: r.created_at,
    garments: [...new Set((r.custom_order_items ?? []).map((i) => i.garment))],
    pieces: (r.custom_order_items ?? []).reduce((sum, i) => sum + i.quantity, 0),
    paid: (r.payments ?? []).filter((p) => p.status === "verified").reduce((sum, p) => sum + Number(p.amount), 0),
    waiting: (r.payments ?? []).filter((p) => p.status === "submitted").reduce((sum, p) => sum + Number(p.amount), 0),
    ...rulesOf(rules.get(r.id)),
  }));
  return { orders, error: res.error && !missingColumn(res.error) ? res.error : null, migrated };
}

export type MyOrder = {
  id: string;
  order_number: string;
  status: OrderStatus;
  description: string | null;
  notes: string | null;
  team_name: string | null;
  needed_by: string | null;
  total_price: number | null;
  decline_reason: string | null;
  created_at: string;
  lines: OrderLine[];
  references: ReferenceImage[];
  /** False until REQUESTS_MIGRATION has run (no team, date, images, or editing yet). */
  migrated: boolean;
  accepted_at: string | null;
  ready_at: string | null;
  completed_at: string | null;
  steps: Partial<Record<Step, string>>;
  photos: { id: string; url: string | null }[];
  history: { id: string; status: OrderStatus; note: string | null; created_at: string; byCustomer: boolean; automatic: boolean }[];
  payments: MyPayment[];
  refunded: number;
  /** What the price is made of and why. Null when it was set before the price breakdown migration. */
  pricing: Pricing | null;
  design: { id: string; url: string | null; label: string } | null;
  /** A checked-out order's lines, with the prices from checkout. */
  priced: ShopOrderLine[];
  /** A checked-out order's code to show at the counter. */
  ticketCode: string | null;
} & OrderRules;

export async function fetchMyOrder(supabase: SupabaseClient, id: string): Promise<{ order: MyOrder | null; error: boolean }> {
  const base = `id, order_number, status, description, notes, total_price, decline_reason, created_at, accepted_at, ready_at, completed_at, customer_id,
    custom_order_items (garment, color, size, quantity, notes, created_at),
    ai_design:ai_designs (id, prompt, generated_image_url),
    order_status_history (id, status, note, created_at, changed_by),
    payments (id, payment_type, amount, method, status, gcash_reference, rejection_reason, created_at, verified_at`;
  // Providers on payments arrive with supabase/migrations/20261019000000_custom_order_e_payments.sql.
  const PROVIDER = ", provider, reference, provider_row:payment_providers (name)";
  const run = (full: boolean, providers: boolean) =>
    supabase
      .from("custom_orders")
      .select(`${base}${providers ? PROVIDER : ""})${full ? ", team_name, needed_by, reference_images" : ""}`)
      .eq("id", id)
      .maybeSingle();
  let res = await run(true, true);
  if (missingColumn(res.error) || res.error?.code === "PGRST200") res = await run(true, false);
  const migrated = !missingColumn(res.error);
  if (!migrated) res = await run(false, false);
  if (res.error) return { order: null, error: true };
  if (!res.data) return { order: null, error: false };
  // A counter order from their design ticket (readable through the ticket) isn't theirs to manage here.
  if (!(res.data as unknown as { customer_id: string | null }).customer_id) return { order: null, error: false };

  type Row = {
    id: string;
    order_number: string;
    status: OrderStatus;
    description: string | null;
    notes: string | null;
    total_price: number | string | null;
    decline_reason: string | null;
    created_at: string;
    accepted_at: string | null;
    ready_at: string | null;
    completed_at: string | null;
    customer_id: string;
    team_name?: string | null;
    needed_by?: string | null;
    reference_images?: string[] | null;
    custom_order_items: (OrderLine & { created_at: string })[] | null;
    order_status_history: { id: string; status: OrderStatus; note: string | null; created_at: string; changed_by: string }[] | null;
    payments:
      | (Omit<MyPayment, "amount" | "sentAmount" | "last4" | "providerName"> & {
          amount: number | string;
          gcash_reference: string | null;
          reference?: string | null;
          provider_row?: { name: string } | null;
        })[]
      | null;
    ai_design: { id: string; prompt: string; generated_image_url: string | null } | null;
  };
  const r = res.data as unknown as Row;

  // Steps, finished photos, and refunds live in their own tables (production and payment migrations).
  // The deadline and the rest of the order approval columns are read apart, so the page still
  // loads before 20261102000000_order_deadlines.sql runs.
  type Extra = RulesRow & {
    counter_tickets: { code: string } | { code: string }[] | null;
    custom_order_items: { garment: string; color: string | null; size: string | null; quantity: number; unit_price: number | string | null; created_at: string }[] | null;
    order_status_history: { id: string; automatic: boolean }[] | null;
    payments: { id: string; sent_amount: number | string | null }[] | null;
  };
  const [stepsRes, photosRes, refundsRes, { data: extra }, { data: priceRow }] = await Promise.all([
    supabase.from("custom_order_steps").select("step, done_at").eq("order_id", id),
    supabase.from("custom_order_photos").select("id, path, created_at").eq("order_id", id).order("created_at"),
    supabase.from("custom_order_refunds").select("amount").eq("order_id", id),
    supabase
      .from("custom_orders")
      .select(
        `${RULES}, counter_tickets (code), custom_order_items (garment, color, size, quantity, unit_price, created_at), order_status_history (id, automatic), payments (id, sent_amount)`,
      )
      .eq("id", id)
      .maybeSingle<Extra>(),
    supabase.from("custom_orders").select("price_lines, price_reason").eq("id", id).maybeSingle<{ price_lines: unknown; price_reason: string | null }>(),
  ]);
  const rules = rulesOf(extra);
  const ticket = Array.isArray(extra?.counter_tickets) ? extra.counter_tickets[0] : extra?.counter_tickets;
  const automatic = new Set((extra?.order_status_history ?? []).filter((h) => h.automatic).map((h) => h.id));
  const sentAmount = new Map((extra?.payments ?? []).map((p) => [p.id, p.sent_amount]));

  const paths = r.reference_images ?? [];
  const photoRows = (photosRes.data ?? []) as { id: string; path: string }[];
  const [signed, signedPhotos] = await Promise.all([
    paths.length ? supabase.storage.from("order-references").createSignedUrls(paths, SIGNED_FOR) : null,
    photoRows.length ? supabase.storage.from("order-photos").createSignedUrls(photoRows.map((p) => p.path), SIGNED_FOR) : null,
  ]);
  const urlFor = new Map((signed?.data ?? []).map((s) => [s.path, s.signedUrl]));
  const photoUrl = new Map((signedPhotos?.data ?? []).map((s) => [s.path, s.signedUrl]));

  // The attached studio design lives in the private ai-designs bucket.
  let designUrl: string | null = r.ai_design?.generated_image_url ?? null;
  if (designUrl && !/^https?:\/\//.test(designUrl)) {
    const { data: d } = await supabase.storage.from("ai-designs").createSignedUrl(designUrl, SIGNED_FOR);
    designUrl = d?.signedUrl ?? null;
  }

  const steps: MyOrder["steps"] = {};
  for (const s of (stepsRes.data ?? []) as { step: Step; done_at: string }[]) steps[s.step] = s.done_at;

  return {
    order: {
      id: r.id,
      order_number: r.order_number,
      status: r.status,
      description: r.description,
      notes: r.notes,
      team_name: r.team_name ?? null,
      needed_by: r.needed_by ?? null,
      total_price: r.total_price === null ? null : Number(r.total_price),
      decline_reason: r.decline_reason,
      created_at: r.created_at,
      lines: (r.custom_order_items ?? [])
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map(({ garment, color, size, quantity, notes }) => ({ garment, color, size: size ?? "One size", quantity, notes })),
      references: paths.map((path) => ({ path, url: urlFor.get(path) ?? null })),
      migrated,
      accepted_at: r.accepted_at,
      ready_at: r.ready_at,
      completed_at: r.completed_at,
      steps,
      photos: photoRows.map((p) => ({ id: p.id, url: photoUrl.get(p.path) ?? null })),
      history: (r.order_status_history ?? [])
        .map((h) => ({ id: h.id, status: h.status, note: h.note, created_at: h.created_at, byCustomer: h.changed_by === r.customer_id, automatic: automatic.has(h.id) }))
        .sort((a, b) => a.created_at.localeCompare(b.created_at)),
      payments: (r.payments ?? [])
        .map(({ gcash_reference, reference, provider_row, amount, ...p }) => {
          const ref = reference ?? gcash_reference;
          return {
            ...p,
            amount: Number(amount),
            sentAmount: sentAmount.get(p.id) ? Number(sentAmount.get(p.id)) : null,
            providerName: provider_row?.name ?? (p.method === "gcash" || gcash_reference ? "GCash" : null),
            last4: ref ? ref.slice(-4) : null,
          };
        })
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
      refunded: ((refundsRes.data ?? []) as { amount: number | string }[]).reduce((sum, f) => sum + Number(f.amount), 0),
      pricing: pricingOf(priceRow),
      design: r.ai_design ? { id: r.ai_design.id, url: designUrl, label: "Design from the studio" } : null,
      priced: rules.shop
        ? [...(extra?.custom_order_items ?? [])]
            .sort((a, b) => a.created_at.localeCompare(b.created_at))
            .map((i) => ({ name: i.garment, size: i.size, color: i.color, price: Number(i.unit_price ?? 0), quantity: i.quantity }))
        : [],
      ticketCode: ticket?.code ?? null,
      ...rules,
    },
    error: false,
  };
}

/** What's paid, waiting, and still due on an order (see moneyOf). */
export const moneyFor = (o: Pick<MyOrder, "total_price" | "payments">) => moneyOf(o.total_price, o.payments);

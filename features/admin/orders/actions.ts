"use server";

import { sendOrderEmailsSoon } from "@/features/shared/email/send";
import { PRODUCTION_MIGRATION, STEPS, type OrderStatus, type Step } from "./data";
import { ownerSession, requireReadyStaff } from "@/features/admin/shell/session";
import { fetchCatalog } from "@/features/shared/catalog/catalog";
import { EXTRA_DAYS, PAY_DAYS, type OrderKind } from "@/features/shared/orders/model";
import { cleanPriceLines, cleanReason, PRICING_MIGRATION, type PriceLine } from "@/features/shared/orders/pricing";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STEP_IDS = STEPS.map((s) => s.id);

export type OrderResult = { ok: true; message?: string } | { ok: false; message: string; stale?: boolean };

type DbError = { code?: string; message?: string; details?: string | null } | null;

/** Plain sentences for what the database refuses. */
function explain(error: DbError, fallback: string): OrderResult {
  const text = error?.message ?? "";
  if (error?.code === "PGRST202" || error?.code === "PGRST205") {
    return { ok: false, message: `This needs the latest database update (${PRODUCTION_MIGRATION}).` };
  }
  const items = error?.details?.match(/^items:([a-z]+)$/)?.[1];
  if (items === "stock") return { ok: false, message: `There isn’t enough in stock: ${text}.` };
  if (items === "paid") return { ok: false, message: "The new total can’t be less than what the customer already paid." };
  if (items === "unavailable") return { ok: false, message: "One of those items isn’t sold anymore. Take it off and try again." };
  if (items === "waiting") return { ok: false, message: "The customer sent a receipt. Check it first, then change the items.", stale: true };
  if (items === "state") return { ok: false, message: "This order’s items can’t change anymore. The page now shows the latest.", stale: true };
  if (items) return { ok: false, message: "Keep at least one item, with 1 to 99 pieces each." };
  const pricing = error?.details?.match(/^price:([a-z]+)$/)?.[1];
  if (pricing === "waiting") return { ok: false, message: "The customer sent a receipt. Check it first, then change the price.", stale: true };
  if (pricing === "state") return { ok: false, message: "The price is fixed once production starts. The page now shows the latest.", stale: true };
  if (pricing === "reason") return { ok: false, message: "Write the reason for the price. The customer reads it." };
  if (pricing) return { ok: false, message: "Those lines don’t add up to a price. Check each one and try again." };
  if (error?.details === "deadline:none") return { ok: false, message: "This order isn’t waiting for its down payment anymore. The page now shows the latest.", stale: true };
  if (/Finish every production step/i.test(text)) return { ok: false, message: "Tick off every production step before marking it ready." };
  const down = text.match(/Record the down payment \(₱([\d.]+)\)/);
  if (down) return { ok: false, message: `Production starts once the down payment (₱${Number(down[1]).toLocaleString("en-PH")}) is paid. Record it under Price and payments.`, stale: true };
  const balance = text.match(/Collect the balance \(₱([\d.]+)\)/);
  if (balance) return { ok: false, message: `Collect the balance (₱${Number(balance[1]).toLocaleString("en-PH")}) before pickup. Record it under Price and payments.`, stale: true };
  const floor = text.match(/less than the ₱([\d.]+) already paid/);
  if (floor) return { ok: false, message: `The price can’t be less than the ₱${Number(floor[1]).toLocaleString("en-PH")} already paid.` };
  if (/can't go from|can no longer change/i.test(text)) return { ok: false, message: "The order moved on since this page loaded. The page now shows the latest.", stale: true };
  if (/up to 4 finished photos/i.test(text)) return { ok: false, message: "An order can have up to 4 photos. Remove one first." };
  if (/Finish the step before|Undo the later steps/i.test(text)) {
    return { ok: false, message: "Steps go in order. Someone may have just changed one; the page now shows the latest.", stale: true };
  }
  if (/accepted or in production|Only an order in production/i.test(text)) {
    return { ok: false, message: "Production steps change only while the order is accepted or in production.", stale: true };
  }
  if (error?.code === "42501") return { ok: false, message: "Your account isn’t allowed to do that." };
  if (error?.code === "P0002") return { ok: false, message: "That order doesn’t exist anymore.", stale: true };
  return { ok: false, message: fallback };
}

const validId = (id: unknown): id is string => typeof id === "string" && UUID.test(id);

/** Staff see custom orders but don't change them; the owner runs every order. */
const OWNER_ONLY: OrderResult = { ok: false, message: "Only the owner can update custom orders." };

/**
 * Moves an order from the status the page showed to the next one. Updating "where status = from"
 * means a change made elsewhere in the meantime is caught rather than overwritten.
 */
async function move(id: string, from: OrderStatus, patch: Record<string, unknown>, fallback: string): Promise<OrderResult> {
  const session = await ownerSession();
  if (!session) return OWNER_ONLY;
  const { supabase } = session;
  if (!validId(id)) return { ok: false, message: "That order doesn’t exist." };
  const { data, error } = await supabase.from("custom_orders").update(patch).eq("id", id).eq("status", from).select("id");
  if (error) return explain(error, fallback);
  if (!data?.length) return { ok: false, message: "The order changed since this page loaded. The page now shows the latest.", stale: true };
  sendOrderEmailsSoon();
  return { ok: true };
}

const PRICE_PARTS: OrderResult = { ok: false, message: "Give every line a name, a quantity, and a price." };
const PRICE_WHY: OrderResult = { ok: false, message: "Write the reason for the price. The customer reads it." };

/** Accepts a request at the total its lines add up to. The customer sees the lines and the reason. */
export async function acceptOrder(id: string, lines: PriceLine[], reason: string): Promise<OrderResult> {
  const session = await ownerSession();
  if (!session) return OWNER_ONLY;
  if (!validId(id)) return { ok: false, message: "That order doesn’t exist." };
  const clean = cleanPriceLines(lines);
  if (!clean) return PRICE_PARTS;
  const why = cleanReason(reason);
  if (!why) return PRICE_WHY;
  const { error } = await session.supabase.rpc("accept_priced_order", { p_order_id: id, p_lines: clean, p_reason: why });
  if (error?.code === "PGRST202") return { ok: false, message: `Accepting orders needs the latest database update (${PRICING_MIGRATION}).` };
  if (error) return explain(error, "We couldn’t accept the order. Try again.");
  sendOrderEmailsSoon();
  return { ok: true, message: `Order accepted. The customer has ${PAY_DAYS} days to pay at least half.` };
}

/** Changes an accepted order's price before production starts. The customer is told why. */
export async function changePrice(id: string, lines: PriceLine[], reason: string): Promise<OrderResult> {
  const session = await ownerSession();
  if (!session) return OWNER_ONLY;
  if (!validId(id)) return { ok: false, message: "That order doesn’t exist." };
  const clean = cleanPriceLines(lines);
  if (!clean) return PRICE_PARTS;
  const why = cleanReason(reason);
  if (!why) return PRICE_WHY;
  const { error } = await session.supabase.rpc("change_order_price", { p_order_id: id, p_lines: clean, p_reason: why });
  if (error?.code === "PGRST202") return { ok: false, message: `Changing the price needs the latest database update (${PRICING_MIGRATION}).` };
  if (error) return explain(error, "We couldn’t save the price. Try again.");
  sendOrderEmailsSoon();
  return { ok: true, message: "Price saved. The customer has been told." };
}

export async function declineOrder(id: string, reason: string): Promise<OrderResult> {
  const why = typeof reason === "string" ? reason.trim().slice(0, 500) : "";
  if (why.length < 3) return { ok: false, message: "Tell the customer why the order is declined." };
  const result = await move(id, "pending", { status: "declined", decline_reason: why }, "We couldn’t decline the order. Try again.");
  return result.ok ? { ok: true, message: "Order declined. The customer has been told why." } : result;
}

export async function markReady(id: string): Promise<OrderResult> {
  const result = await move(id, "in_progress", { status: "ready" }, "We couldn’t mark the order ready. Try again.");
  return result.ok ? { ok: true, message: "Marked ready for pickup. The customer has been told." } : result;
}

/** A ready order goes back to production, with what needs fixing written into its history. */
export async function backToProduction(id: string, reason: string): Promise<OrderResult> {
  const session = await ownerSession();
  if (!session) return OWNER_ONLY;
  const { supabase } = session;
  if (!validId(id)) return { ok: false, message: "That order doesn’t exist." };
  const why = typeof reason === "string" ? reason.trim().slice(0, 300) : "";
  if (why.length < 3) return { ok: false, message: "Say what needs fixing." };
  const { error } = await supabase.rpc("reopen_custom_order", { p_order_id: id, p_reason: why });
  if (error) return explain(error, "We couldn’t move the order back. Try again.");
  return { ok: true, message: "Back in production. The customer has been told it needs a little more work." };
}

/** Hands a ready order over. Staff can do this for checked-out orders; the owner for any order. */
export async function completeOrder(id: string): Promise<OrderResult> {
  const { supabase, profile } = await requireReadyStaff();
  if (!validId(id)) return { ok: false, message: "That order doesn’t exist." };
  const { error } = await supabase.rpc("hand_over_order", { p_order_id: id });
  // Before the deadlines update: the owner completes it as always.
  if (error?.code === "PGRST202" && profile.role === "owner") {
    const result = await move(id, "ready", { status: "completed" }, "We couldn’t complete the order. Try again.");
    return result.ok ? { ok: true, message: "Order completed." } : result;
  }
  if (error) return explain(error, "We couldn’t complete the order. Try again.");
  return { ok: true, message: "Order completed." };
}

/** The owner gives a customer 1, 3, or 5 more days to pay. */
export async function extendPayment(id: string, days: number): Promise<OrderResult> {
  const session = await ownerSession();
  if (!session) return { ok: false, message: "Only the owner can give more time." };
  if (!validId(id)) return { ok: false, message: "That order doesn’t exist." };
  if (!(EXTRA_DAYS as readonly number[]).includes(days)) return { ok: false, message: "Pick 1, 3, or 5 days." };
  const { error } = await session.supabase.rpc("extend_payment", { p_order_id: id, p_days: days });
  if (error) return explain(error, "We couldn’t add the time. Try again.");
  return { ok: true, message: `${days} more ${days === 1 ? "day" : "days"} given. The customer has been told.` };
}

export type ItemChoice = { variantId: string; name: string; size: string | null; color: string | null; price: number; /** Null for designs, which keep no stock. */ stock: number | null };

/** Items the owner can add to a checked-out order: the same kind, by name. */
export async function findItems(kind: OrderKind, query: string): Promise<{ ok: true; items: { name: string; choices: ItemChoice[] }[] } | { ok: false; message: string }> {
  const session = await ownerSession();
  if (!session) return { ok: false, message: "Only the owner can change an approved order." };
  const needle = typeof query === "string" ? query.trim().toLowerCase().slice(0, 80) : "";
  if (needle.length < 2) return { ok: true, items: [] };
  const { products, error } = await fetchCatalog(session.supabase);
  if (error) return { ok: false, message: "We couldn’t load the items. Try again." };
  const items = products
    .filter((p) => p.is_active && p.made_to_order === (kind === "made") && p.name.toLowerCase().includes(needle))
    .map((p) => ({
      name: p.name,
      choices: p.variants
        .filter((v) => v.is_active)
        .map((v) => ({ variantId: v.id, name: p.name, size: v.size, color: v.color, price: v.price, stock: p.made_to_order ? null : v.stock_quantity })),
    }))
    .filter((p) => p.choices.length > 0)
    .slice(0, 6);
  return { ok: true, items };
}

/** The owner changes a checked-out order's items at the counter. `items` is the whole order as it should be. */
export async function changeItems(id: string, items: { variantId: string; quantity: number }[]): Promise<OrderResult> {
  const session = await ownerSession();
  if (!session) return { ok: false, message: "Only the owner can change an approved order." };
  if (!validId(id)) return { ok: false, message: "That order doesn’t exist." };
  if (!Array.isArray(items) || !items.length || items.length > 200 || items.some((i) => !validId(i?.variantId) || !Number.isInteger(i?.quantity) || i.quantity < 1 || i.quantity > 99)) {
    return { ok: false, message: "Keep at least one item, with 1 to 99 pieces each." };
  }
  const { error } = await session.supabase.rpc("change_order_items", {
    p_order_id: id,
    p_items: items.map((i) => ({ variant_id: i.variantId, quantity: i.quantity })),
  });
  if (error) return explain(error, "We couldn’t change the items. Nothing was saved; try again.");
  return { ok: true, message: "Items changed. The customer has been told the new total." };
}

export async function cancelOrder(id: string, reason: string): Promise<OrderResult> {
  const session = await ownerSession();
  if (!session) return OWNER_ONLY;
  const { supabase } = session;
  if (!validId(id)) return { ok: false, message: "That order doesn’t exist." };
  const why = typeof reason === "string" ? reason.trim().slice(0, 500) : "";
  if (why.length < 3) return { ok: false, message: "Say why the order is cancelled." };
  const { error } = await supabase.rpc("cancel_custom_order", { p_order_id: id, p_reason: why });
  if (error) return explain(error, "We couldn’t cancel the order. Try again.");
  sendOrderEmailsSoon();
  return { ok: true, message: "Order cancelled. The customer has been told." };
}

export async function setStep(id: string, step: Step, done: boolean): Promise<OrderResult> {
  const session = await ownerSession();
  if (!session) return OWNER_ONLY;
  const { supabase } = session;
  if (!validId(id) || !STEP_IDS.includes(step) || typeof done !== "boolean") return { ok: false, message: "That step doesn’t exist." };
  const { error } = await supabase.rpc("set_production_step", { p_order_id: id, p_step: step, p_done: done });
  if (error) return explain(error, "We couldn’t update the step. Try again.");
  return { ok: true };
}

export async function reprintOrder(id: string, reason: string): Promise<OrderResult> {
  const session = await ownerSession();
  if (!session) return OWNER_ONLY;
  const { supabase } = session;
  if (!validId(id)) return { ok: false, message: "That order doesn’t exist." };
  const why = typeof reason === "string" ? reason.trim().slice(0, 300) : "";
  if (why.length < 3) return { ok: false, message: "Say what failed inspection." };
  const { error } = await supabase.rpc("reprint_custom_order", { p_order_id: id, p_reason: why });
  if (error) return explain(error, "We couldn’t send the order back for a reprint. Try again.");
  return { ok: true, message: "Sent back to printing. Every step starts over." };
}

const PHOTO_FILE = /^[0-9a-f-]{36}\/[A-Za-z0-9-]+\.(webp|jpe?g|png)$/;

/** Records a photo already uploaded to order-photos/{order id}/… by the browser. */
export async function addPhoto(id: string, path: string): Promise<OrderResult> {
  const session = await ownerSession();
  if (!session) return OWNER_ONLY;
  const { supabase, profile } = session;
  if (!validId(id) || typeof path !== "string" || !PHOTO_FILE.test(path) || !path.startsWith(`${id}/`)) {
    return { ok: false, message: "That photo didn’t upload properly. Try again." };
  }
  const { error } = await supabase.from("custom_order_photos").insert({ order_id: id, path, created_by: profile.id });
  if (error) {
    // A retried save of the same file is already recorded: nothing to undo.
    if (error.code === "23505") return { ok: true };
    // Otherwise don't leave an orphan file behind when the record is refused.
    await supabase.storage.from("order-photos").remove([path]);
    return explain(error, "We couldn’t save the photo. Try again.");
  }
  return { ok: true };
}

export async function removePhoto(id: string, photoId: string): Promise<OrderResult> {
  const session = await ownerSession();
  if (!session) return OWNER_ONLY;
  const { supabase } = session;
  if (!validId(id) || !validId(photoId)) return { ok: false, message: "That photo doesn’t exist." };
  const { data, error } = await supabase.from("custom_order_photos").delete().eq("id", photoId).eq("order_id", id).select("path");
  if (error) return explain(error, "We couldn’t remove the photo. Try again.");
  const path = (data?.[0] as { path?: string } | undefined)?.path;
  if (path) await supabase.storage.from("order-photos").remove([path]);
  return { ok: true };
}

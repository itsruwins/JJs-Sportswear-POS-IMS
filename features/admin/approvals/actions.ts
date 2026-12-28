"use server";

import { ownerSession } from "@/features/admin/shell/session";
import type { OrderResult } from "@/features/admin/orders/actions";
import { sendOrderEmailsSoon } from "@/features/shared/email/send";
import { PAY_DAYS, SHOP_ORDERS_MIGRATION, SHOP_ORDER_TEXT, type ShopOrderStatus } from "@/features/shared/orders/model";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

const OWNER_ONLY: OrderResult = { ok: false, message: "Only the owner can approve or reject orders." };
const GONE: OrderResult = { ok: false, message: "That order doesn’t exist anymore.", stale: true };

function explain(error: { code?: string; message?: string; details?: string | null }, fallback: string): OrderResult {
  if (error.code === "PGRST202") return { ok: false, message: `This needs the latest database update (${SHOP_ORDERS_MIGRATION}).` };
  if (error.details === "unavailable") {
    return { ok: false, message: `The shop can’t supply everything in this order: ${error.message}. Reject it with a reason, and the customer can order again.`, stale: true };
  }
  const state = error.details?.match(/^state:([a-z]+)$/)?.[1] as ShopOrderStatus | undefined;
  if (state === "cancelled") return { ok: false, message: "The customer cancelled this order. The page now shows the latest.", stale: true };
  if (state) return { ok: false, message: `This order was already answered (${(SHOP_ORDER_TEXT[state] ?? state).toLowerCase()}). The page now shows the latest.`, stale: true };
  if (error.details === "reason") return { ok: false, message: "Write a short reason. The customer sees it." };
  if (error.code === "P0002") return GONE;
  if (error.code === "42501") return OWNER_ONLY;
  return { ok: false, message: fallback };
}

/** Approves a waiting order: makes its order and ticket, sets ready-made stock aside, and tells the customer. */
export async function approveOrder(id: string): Promise<OrderResult> {
  const session = await ownerSession();
  if (!session) return OWNER_ONLY;
  if (!validId(id)) return GONE;
  const { data, error } = await session.supabase.rpc("approve_shop_order", { p_order_id: id });
  if (error) return explain(error, "We couldn’t approve the order. Try again.");
  sendOrderEmailsSoon();
  return { ok: true, message: `Order approved. The customer has ticket ${data} and ${PAY_DAYS} days to pay at least half.` };
}

/** Rejects a waiting order with a reason the customer sees; its items go back to their cart. */
export async function rejectOrder(id: string, reason: string): Promise<OrderResult> {
  const session = await ownerSession();
  if (!session) return OWNER_ONLY;
  if (!validId(id)) return GONE;
  const text = typeof reason === "string" ? reason.trim().slice(0, 500) : "";
  if (text.length < 3) return { ok: false, message: "Write a short reason. The customer sees it." };
  const { error } = await session.supabase.rpc("reject_shop_order", { p_order_id: id, p_reason: text });
  if (error) return explain(error, "We couldn’t reject the order. Try again.");
  sendOrderEmailsSoon();
  return { ok: true, message: "Order rejected. The customer has been told why." };
}

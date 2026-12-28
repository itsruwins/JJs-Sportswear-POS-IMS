"use server";

import { redirect } from "next/navigation";
import { refresh } from "next/cache";
import { requireVerifiedCustomer } from "@/features/customer/shell/session";
import { MAX_WAITING, SHOP_ORDERS_MIGRATION, type ShopOrderKind } from "@/features/shared/orders/model";
import { checkDetails, cleanDetails, type CheckoutDetails, type CheckoutErrors } from "./validation";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

export type CheckoutResult = { ok: true } | { ok: false; message: string; errors?: CheckoutErrors };

const GONE: CheckoutResult = { ok: false, message: "That order doesn’t exist anymore." };

function explain(error: { code?: string; details?: string | null }): CheckoutResult {
  if (error.code === "PGRST202") return { ok: false, message: `Checking out needs the latest database update (${SHOP_ORDERS_MIGRATION}). Ask the shop to run it.` };
  switch (error.details) {
    case "phone":
      return { ok: false, message: "Check the phone number.", errors: { phone: "Enter a number the shop can call, like 0917 123 4567." } };
    case "needed_by":
      return { ok: false, message: "Check the date.", errors: { neededBy: "That date has already passed. Pick today or later." } };
    case "waiting":
      return { ok: false, message: `You already have ${MAX_WAITING} orders waiting for the shop. Send this one after one of them is answered.` };
    case "empty":
      return { ok: false, message: "Nothing here can be ordered right now. Go back to your cart to see what changed." };
    case "changed":
      return { ok: false, message: "A price or the stock just changed, so nothing was sent. The page now shows the latest. Check it, then send again." };
    case "closed":
      return { ok: false, message: "The shop has already answered this order, so it can’t be changed." };
  }
  if (error.code === "22007" || error.code === "22008") return { ok: false, message: "Check the date.", errors: { neededBy: "Pick the date from the calendar." } };
  if (error.code === "P0002") return GONE;
  if (error.code === "42501") return { ok: false, message: "Only customer accounts can order." };
  return { ok: false, message: "We couldn’t do that just now. Check your connection and try again." };
}

function checked(raw: CheckoutDetails) {
  const details = cleanDetails(raw);
  const errors = checkDetails(details);
  const first = Object.values(errors)[0];
  return { details, problem: first ? ({ ok: false, message: first, errors } satisfies CheckoutResult) : null };
}

/**
 * Sends one kind of the cart to the shop, then opens the order. `total` is what the page showed:
 * the database sends nothing if a price or the stock moved since. The same `requestId` sent twice
 * makes one order.
 */
export async function placeOrder(kind: ShopOrderKind, total: number, raw: CheckoutDetails, requestId: string): Promise<CheckoutResult> {
  const { supabase } = await requireVerifiedCustomer();
  if ((kind !== "ready" && kind !== "design") || typeof total !== "number" || !Number.isFinite(total) || !validId(requestId)) {
    return { ok: false, message: "We couldn’t send your order just now. Refresh the page and try again." };
  }
  const { details, problem } = checked(raw);
  if (problem) return problem;
  const { data, error } = await supabase.rpc("place_shop_order", {
    p_kind: kind,
    p_phone: details.phone,
    p_team: details.team || null,
    p_needed_by: details.neededBy || null,
    p_roster: details.roster || null,
    p_total: total,
    p_request_id: requestId,
  });
  if (error || !validId(data)) {
    refresh();
    return explain(error ?? {});
  }
  // Replaces checkout, so Back goes to the cart and not to a form that's already sent.
  redirect(`/orders/shop/${data}`, "replace");
}

/** Changes the phone number and team details while the shop hasn't answered. */
export async function updateOrder(orderId: string, raw: CheckoutDetails): Promise<CheckoutResult> {
  const { supabase } = await requireVerifiedCustomer();
  if (!validId(orderId)) return GONE;
  const { details, problem } = checked(raw);
  if (problem) return problem;
  const { error } = await supabase.rpc("update_shop_order", {
    p_order_id: orderId,
    p_phone: details.phone,
    p_team: details.team || null,
    p_needed_by: details.neededBy || null,
    p_roster: details.roster || null,
  });
  refresh();
  return error ? explain(error) : { ok: true };
}

/** Cancels an order the shop hasn't answered; its items go back to the cart. */
export async function cancelOrder(orderId: string): Promise<CheckoutResult> {
  const { supabase } = await requireVerifiedCustomer();
  if (!validId(orderId)) return GONE;
  const { error } = await supabase.rpc("cancel_shop_order", { p_order_id: orderId });
  refresh();
  return error ? explain(error) : { ok: true };
}

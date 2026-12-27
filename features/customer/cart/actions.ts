"use server";

import { refresh } from "next/cache";
import { getViewer } from "@/features/customer/shell/session";
import { DESIGN_TICKETS_MIGRATION } from "@/features/shared/tickets/model";
import { changeGuestCart, readGuestCart, writeGuestCart, type GuestLine } from "./guest";
import { CART_MIGRATION, MAX_PER_LINE } from "./model";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CartResult =
  | { ok: true; quantity: number; capped: boolean }
  | { ok: false; message: string; reason?: "sold_out" | "unavailable" | "full" };

/** Plain sentences for what cart_set refuses. */
function explain(error: { code?: string; message?: string; details?: string | null }): CartResult {
  if (error.code === "PGRST202") {
    return { ok: false, message: `The cart needs the latest database update (${CART_MIGRATION}). Ask the shop to run it.` };
  }
  const reason = error.details === "sold_out" || error.details === "unavailable" || error.details === "full" ? error.details : undefined;
  if (reason) return { ok: false, message: error.message ?? "Check your cart and try again.", reason };
  if (error.code === "22023") return { ok: false, message: error.message ?? `Pick between 1 and ${MAX_PER_LINE} pieces.` };
  if (error.code === "42501") return { ok: false, message: "Only customer accounts have a cart." };
  return { ok: false, message: "We couldn’t update your cart just now. Check your connection and try again." };
}

async function cartSet(variantId: string, quantity: number, add: boolean): Promise<CartResult> {
  if (typeof variantId !== "string" || !UUID.test(variantId) || !Number.isInteger(quantity) || quantity < 0 || quantity > MAX_PER_LINE) {
    return { ok: false, message: `Pick between 1 and ${MAX_PER_LINE} pieces.` };
  }
  const { supabase, profile } = await getViewer();
  if (!profile) {
    const r = await changeGuestCart(supabase, [{ variantId, quantity }], add);
    refresh();
    return r.ok ? { ok: true, quantity: r.quantities[0], capped: !add && r.quantities[0] < quantity } : r;
  }
  const { data, error } = await supabase.rpc("cart_set", { p_variant_id: variantId, p_quantity: quantity, p_add: add });
  // Refresh either way: a refusal usually means stock moved, and the page should show it.
  refresh();
  if (error) return explain(error);
  const now = Number(data);
  return { ok: true, quantity: now, capped: quantity > 0 && (add ? false : now < quantity) };
}

/** Adds pieces of one size and color; the database caps the line at the stock on hand. */
export async function addToCart(variantId: string, quantity = 1): Promise<CartResult> {
  return cartSet(variantId, quantity, true);
}

/** Sets a line's quantity; 0 removes it. */
export async function setCartQuantity(variantId: string, quantity: number): Promise<CartResult> {
  return cartSet(variantId, quantity, false);
}

export type RunResult = { ok: true; pieces: number } | { ok: false; message: string };

export async function addRunToCart(sizes: { variantId: string; quantity: number }[]): Promise<RunResult> {
  const ok =
    Array.isArray(sizes) &&
    sizes.length >= 1 &&
    sizes.length <= 20 &&
    new Set(sizes.map((s) => s?.variantId)).size === sizes.length &&
    sizes.every((s) => typeof s?.variantId === "string" && UUID.test(s.variantId) && Number.isInteger(s.quantity) && s.quantity >= 1 && s.quantity <= MAX_PER_LINE);
  if (!ok) return { ok: false, message: `Pick at least one size, up to ${MAX_PER_LINE} pieces each.` };
  const { supabase, profile } = await getViewer();
  if (!profile) {
    const r = await changeGuestCart(supabase, sizes, true);
    refresh();
    return r.ok ? { ok: true, pieces: r.quantities.reduce((n, q) => n + q, 0) } : r;
  }
  const { data, error } = await supabase.rpc("cart_add_run", {
    p_items: sizes.map((s) => ({ variant_id: s.variantId, quantity: s.quantity })),
  });
  refresh();
  if (error) {
    if (error.code === "PGRST202") {
      return { ok: false, message: `Designs in the cart need the latest database update (${DESIGN_TICKETS_MIGRATION}). Ask the shop to run it.` };
    }
    const r = explain(error);
    return { ok: false, message: r.ok ? "" : r.message };
  }
  return { ok: true, pieces: Number(data) };
}

/** Lines sent to the database at the same time while a guest cart moves over. */
const MERGE_AT_ONCE = 5;

/**
 * Moves the cart built before logging in into the account's cart. A size that's in both keeps the
 * larger count instead of the sum, so running this twice can't double an order. Lines that sold
 * out or left the shop in the meantime are dropped; a line that failed for another reason (a lost
 * connection) stays on the device and is tried again on the next page.
 */
export async function mergeGuestCart(): Promise<void> {
  const { supabase, profile } = await getViewer();
  if (!profile) return;
  const guest = await readGuestCart();
  if (guest.length === 0) return;

  // Without the saved counts a larger one could be overwritten, so a failed read waits for the next try.
  const { data: rows, error: unread } = await supabase
    .from("cart_items")
    .select("variant_id, quantity")
    .eq("customer_id", profile.id)
    .returns<{ variant_id: string; quantity: number }[]>();
  if (unread) return;
  const saved = new Map(rows.map((r) => [r.variant_id, r.quantity]));
  const toMove = guest.filter((l) => l.quantity > (saved.get(l.variantId) ?? 0));
  const failed: GuestLine[] = [];
  for (let i = 0; i < toMove.length; i += MERGE_AT_ONCE) {
    await Promise.all(
      toMove.slice(i, i + MERGE_AT_ONCE).map(async (l) => {
        const { error } = await supabase.rpc("cart_set", { p_variant_id: l.variantId, p_quantity: l.quantity, p_add: false });
        const refused = error?.details === "sold_out" || error?.details === "unavailable" || error?.details === "full";
        if (error && !refused) failed.push(l);
      }),
    );
  }
  await writeGuestCart(failed);
  refresh();
}

import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MAX_LINES, MAX_PER_LINE } from "./model";

// The cart of someone who hasn't logged in: variant ids and quantities in a cookie on their
// device, nothing else. Prices and stock always come from the database. It follows the same rules
// as cart_set (supabase/migrations/20261027000000_design_tickets.sql) and moves into the
// account's cart at login (mergeGuestCart in actions.ts).

const COOKIE = "jj-cart";
const DAYS_KEPT = 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type GuestLine = { variantId: string; quantity: number };

/** "<variant id>.<quantity>" joined with "~": 50 lines stay well under a cookie's 4 KB. */
function parse(raw: string | undefined): GuestLine[] {
  const lines = new Map<string, number>();
  for (const part of (raw ?? "").split("~")) {
    const [variantId, q] = part.split(".");
    const quantity = Number(q);
    if (!UUID.test(variantId) || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_PER_LINE) continue;
    if (lines.size < MAX_LINES) lines.set(variantId, quantity);
  }
  return [...lines].map(([variantId, quantity]) => ({ variantId, quantity }));
}

/** The guest cart, oldest line first. */
export async function readGuestCart() {
  return parse((await cookies()).get(COOKIE)?.value);
}

/** Only from a server action: a page can't set cookies while it renders. */
export async function writeGuestCart(lines: GuestLine[]) {
  const jar = await cookies();
  if (lines.length === 0) {
    jar.delete(COOKIE);
    return;
  }
  jar.set(COOKIE, lines.map((l) => `${l.variantId}.${l.quantity}`).join("~"), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: DAYS_KEPT * 24 * 60 * 60,
  });
}

export const guestPieces = (lines: GuestLine[]) => lines.reduce((sum, l) => sum + l.quantity, 0);

type StockRow = {
  id: string;
  stock_quantity: number;
  is_active: boolean;
  products: { is_active: boolean; made_to_order: boolean | null } | null;
};

export type GuestChange =
  | { ok: true; quantities: number[] }
  | { ok: false; message: string; reason?: "sold_out" | "unavailable" | "full" };

/**
 * Adds to (or sets) lines of the guest cart, all or nothing. Ready-made pieces are capped at the
 * stock on hand; a design keeps no stock. Returns what each line holds now, in the order asked.
 */
export async function changeGuestCart(supabase: SupabaseClient, changes: GuestLine[], add: boolean): Promise<GuestChange> {
  const cart = new Map((await readGuestCart()).map((l) => [l.variantId, l.quantity]));
  const wanted = changes.map((c) => ({
    variantId: c.variantId.toLowerCase(),
    quantity: (add ? (cart.get(c.variantId.toLowerCase()) ?? 0) : 0) + c.quantity,
  }));

  // Taking a line out needs no lookup, so it works even for an item the shop no longer sells.
  const kept = wanted.filter((w) => w.quantity > 0);
  const stock = new Map<string, StockRow>();
  if (kept.length > 0) {
    const { data, error } = await supabase
      .from("product_variants")
      .select("id, stock_quantity, is_active, products (is_active, made_to_order)")
      .in("id", kept.map((w) => w.variantId))
      .returns<StockRow[]>();
    if (error) return { ok: false, message: "We couldn’t update your cart just now. Check your connection and try again." };
    for (const row of data) stock.set(row.id, row);
  }

  const quantities: number[] = [];
  for (const { variantId, quantity } of wanted) {
    if (quantity <= 0) {
      cart.delete(variantId);
      quantities.push(0);
      continue;
    }
    const v = stock.get(variantId);
    if (!v || !v.is_active || !v.products?.is_active) return { ok: false, message: "This item isn’t sold anymore.", reason: "unavailable" };
    const design = !!v.products.made_to_order;
    if (!design && v.stock_quantity <= 0) return { ok: false, message: "This size just sold out.", reason: "sold_out" };
    if (!cart.has(variantId) && cart.size >= MAX_LINES) {
      return { ok: false, message: `Your cart holds up to ${MAX_LINES} different items.`, reason: "full" };
    }
    const now = Math.min(quantity, MAX_PER_LINE, design ? MAX_PER_LINE : v.stock_quantity);
    cart.set(variantId, now);
    quantities.push(now);
  }

  await writeGuestCart([...cart].map(([variantId, quantity]) => ({ variantId, quantity })));
  return { ok: true, quantities };
}

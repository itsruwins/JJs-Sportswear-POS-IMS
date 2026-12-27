// Shop orders: what a customer checks out, waiting for the owner. Approving one makes its
// counter ticket. Shared because the customer sends them and the owner decides. No database here.

import { sortSizes } from "@/features/shared/catalog/catalog";

export const SHOP_ORDERS_MIGRATION = "supabase/migrations/20261101000000_order_approval.sql";

export type ShopOrderKind = "ready" | "design";
export type ShopOrderStatus = "pending" | "approved" | "rejected" | "cancelled";

/** Orders one customer can have waiting at a time, as the database limits it. */
export const MAX_WAITING = 3;

/** Days to pay at least half once an order is approved, as the database sets it. */
export const PAY_DAYS = 5;

export const SHOP_ORDER_TEXT: Record<ShopOrderStatus, string> = {
  pending: "Waiting for approval",
  approved: "Approved",
  rejected: "Not approved",
  cancelled: "Cancelled",
};

export type ShopOrderLine = { name: string; size: string | null; color: string | null; price: number; quantity: number };

export const piecesOf = (lines: { quantity: number }[]) => lines.reduce((n, l) => n + l.quantity, 0);
export const totalOf = (lines: { quantity: number; price: number }[]) => Math.round(lines.reduce((n, l) => n + l.quantity * l.price, 0) * 100) / 100;

/** Lines grouped by item and color (a design and its style), sizes in the shop's order. */
export function runsOf<L extends ShopOrderLine>(lines: L[]) {
  const runs = new Map<string, { key: string; name: string; color: string | null; lines: L[] }>();
  for (const l of lines) {
    const key = `${l.name}|${l.color ?? ""}`;
    const run = runs.get(key) ?? { key, name: l.name, color: l.color, lines: [] };
    run.lines.push(l);
    runs.set(key, run);
  }
  return [...runs.values()].map((r) => {
    const order = sortSizes(r.lines.map((l) => l.size ?? ""));
    return { ...r, lines: [...r.lines].sort((a, b) => order.indexOf(a.size ?? "") - order.indexOf(b.size ?? "")) };
  });
}

// How a custom order's price was worked out: lines that add up to the total, and the owner's
// reason. Shared because the owner writes it and the customer reads it. No database here.

export const PRICING_MIGRATION = "supabase/migrations/20261109000000_price_breakdown.sql";

/** One line of the price. A discount has a negative price. */
export type PriceLine = { label: string; quantity: number; price: number };
export type Pricing = { lines: PriceLine[]; reason: string };

// The same limits the database keeps.
export const MAX_PRICE_LINES = 20;
export const MAX_LINE_LABEL = 80;
export const MAX_LINE_QUANTITY = 9999;
export const MIN_REASON = 3;
export const MAX_REASON = 500;
const TOO_MUCH = 10_000_000;

const centavos = (n: number) => Math.round(n * 100);
export const lineTotal = (l: Pick<PriceLine, "quantity" | "price">) => (l.quantity * centavos(l.price)) / 100;
export const priceTotal = (lines: Pick<PriceLine, "quantity" | "price">[]) => lines.reduce((sum, l) => sum + l.quantity * centavos(l.price), 0) / 100;

/** The lines as they'll be saved, or null if any of them isn't usable. */
export function cleanPriceLines(input: unknown): PriceLine[] | null {
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_PRICE_LINES) return null;
  const lines: PriceLine[] = [];
  for (const l of input as (Partial<PriceLine> | null)[]) {
    const label = typeof l?.label === "string" ? l.label.trim() : "";
    const { quantity, price } = l ?? {};
    if (!label || label.length > MAX_LINE_LABEL) return null;
    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_LINE_QUANTITY) return null;
    if (typeof price !== "number" || !Number.isFinite(price) || Math.abs(price) >= TOO_MUCH) return null;
    lines.push({ label, quantity, price: centavos(price) / 100 });
  }
  const total = priceTotal(lines);
  return total > 0 && total < TOO_MUCH ? lines : null;
}

export const cleanReason = (input: unknown) => {
  const reason = typeof input === "string" ? input.trim() : "";
  return reason.length >= MIN_REASON && reason.length <= MAX_REASON ? reason : null;
};

/** What the database has for an order. Null when it was priced without lines, or before the update. */
export function pricingOf(row: { price_lines: unknown; price_reason: string | null } | null | undefined): Pricing | null {
  const lines = cleanPriceLines(row?.price_lines);
  return lines && row?.price_reason ? { lines, reason: row.price_reason } : null;
}

/** A history note about the price, split into its headline and the reason. Null for any other note. */
export function priceNote(note: string | null): { title: string; text: string } | null {
  const m = note?.match(/^(Price changed|Price explained)(?:: (.+?))?\. Reason: ([\s\S]+)$/);
  return m ? { title: m[2] ? `${m[1]}: ${m[2]}` : m[1], text: m[3] } : null;
}

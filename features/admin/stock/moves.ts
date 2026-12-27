import type { StockMove } from "@/features/shared/catalog/catalog";

const LABEL: Record<StockMove["transaction_type"], string> = {
  restock: "Restock",
  return: "Return",
  damage: "Damage",
  adjustment: "Recount",
  sale: "Sale",
};

/** What a stock change was. Pieces set aside for an approved order are logged as adjustments, but nobody recounted. */
export function moveLabel(m: Pick<StockMove, "transaction_type" | "reason">) {
  if (m.transaction_type === "adjustment" && m.reason?.startsWith("Set aside for ticket ")) return "Set aside";
  if (m.transaction_type === "adjustment" && m.reason?.startsWith("No longer set aside for ticket ")) return "Put back";
  return LABEL[m.transaction_type];
}

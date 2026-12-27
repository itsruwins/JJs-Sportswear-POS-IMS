import { SHOP_ORDER_TEXT, type ShopOrderStatus } from "@/features/shared/orders/model";

/** Amber is for an order waiting on the shop, the same as a new custom request. */
export function ShopOrderPill({ status }: { status: ShopOrderStatus }) {
  const tone =
    status === "pending"
      ? "bg-signal text-signal-ink"
      : status === "approved"
        ? "text-ink shadow-[inset_0_0_0_1px_var(--ink)]"
        : "bg-ground-2 text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]";
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[0.75rem] font-semibold ${tone}`}>
      {status === "pending" ? "To approve" : status === "rejected" ? "Rejected" : SHOP_ORDER_TEXT[status]}
    </span>
  );
}

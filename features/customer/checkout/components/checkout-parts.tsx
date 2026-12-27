import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { formatPeso } from "@/features/shared/catalog/catalog";
import { piecesOf, PAY_DAYS, runsOf, SHOP_ORDER_TEXT, totalOf, type ShopOrderKind, type ShopOrderLine, type ShopOrderStatus } from "@/features/shared/orders/model";
import { downPaymentOf, ticketTime } from "@/features/shared/tickets/model";
import { DesignRuns } from "@/features/customer/tickets/components/ticket-order";
import type { MyShopOrder } from "@/features/customer/checkout/data";

/** Waiting is outlined ink like any order in motion; the closed ones recede. */
export function ShopOrderPill({ status }: { status: ShopOrderStatus }) {
  const tone = status === "pending" || status === "approved" ? "text-ink shadow-[inset_0_0_0_1.5px_var(--ink)]" : "bg-ground-2 text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]";
  return (
    <span className={`inline-flex h-7 shrink-0 items-center whitespace-nowrap rounded-full px-3 text-[0.8125rem] font-semibold ${tone}`}>
      {SHOP_ORDER_TEXT[status]}
    </span>
  );
}

/** What's in the order: one row per item and color, with its sizes. */
export function OrderLines({ lines }: { lines: ShopOrderLine[] }) {
  return <DesignRuns runs={runsOf(lines).map((r) => ({ ...r, style: r.color }))} />;
}

export function OrderTotal({ total }: { total: number }) {
  return (
    <dl className="mt-1 text-[0.9375rem]">
      <div className="flex items-baseline justify-between gap-3 py-2.5">
        <dt className="font-semibold text-ink">Total</dt>
        <dd className="voice-board tabular text-[1.75rem] leading-none text-ink">{formatPeso(total)}</dd>
      </div>
      <div className="flex items-baseline justify-between gap-3 border-t border-line py-2.5">
        <dt className="text-ink-2">At least half once approved</dt>
        <dd className="tabular font-semibold text-ink">{formatPeso(downPaymentOf(total))}</dd>
      </div>
    </dl>
  );
}

/** What happens after sending, in the order it happens. */
export function NextSteps({ kind }: { kind: ShopOrderKind }) {
  const steps = [
    kind === "design" ? "The shop checks the design and the cloth. You’ll get a notification with the answer." : "The shop checks the stock. You’ll get a notification with the answer.",
    `Once it’s approved you get a ticket with a QR code, and ${PAY_DAYS} days to pay at least half, online or at the shop.`,
    kind === "design" ? "Your order is made after that payment. Pay the rest when you pick it up." : "Your items are then ready. Show the ticket at the shop, pay the rest, and take them.",
  ];
  return (
    <ol className="mt-1 text-[0.9375rem] leading-relaxed text-ink-2">
      {steps.map((s, i) => (
        <li key={s} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-2 border-t border-line py-3 first:border-t-0">
          <span aria-hidden="true" className="voice-board tabular text-[1.125rem] leading-[1.6] text-ink">
            {i + 1}
          </span>
          <span>{s}</span>
        </li>
      ))}
    </ol>
  );
}

/** An order on the Orders list, ruled like a custom order's row. */
export function ShopOrderRow({ order: o }: { order: MyShopOrder }) {
  const names = [...new Set(o.lines.map((l) => l.name))];
  const pieces = piecesOf(o.lines);
  return (
    <li>
      <Link href={`/orders/shop/${o.id}`} className="group flex items-center gap-4 py-4 hover:bg-ground-2/60 sm:px-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="tabular text-[0.875rem] font-semibold text-ink-2">{o.number}</span>
            <ShopOrderPill status={o.status} />
          </div>
          <p className="mt-1.5 truncate text-[1.0625rem] font-semibold text-ink">
            {names.slice(0, 2).join(", ")}
            {names.length > 2 && ` +${names.length - 2}`}
          </p>
          <p className="mt-0.5 text-[0.875rem] text-ink-2">
            {o.team && `${o.team} · `}
            <span className="tabular">{pieces}</span> {pieces === 1 ? "piece" : "pieces"} · <span className="tabular">{formatPeso(totalOf(o.lines))}</span>
          </p>
          <p className="tabular mt-0.5 text-[0.8125rem] text-ink-2">Sent {ticketTime(o.createdAt)}</p>
        </div>
        <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-ink-2 transition-transform group-hover:translate-x-0.5" />
      </Link>
    </li>
  );
}

import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { SectionTitle, ShopDetails } from "@/features/customer/cart/components/cart-parts";
import { piecesLabel } from "@/features/customer/cart/model";
import { pageShell } from "@/features/customer/shell/components/page-parts";
import { piecesOf, totalOf } from "@/features/shared/orders/model";
import { ticketTime } from "@/features/shared/tickets/model";
import type { MyShopOrder } from "@/features/customer/checkout/data";
import { CancelShopOrder, OrderDetailsForm } from "./checkout-order-actions";
import { NextSteps, OrderLines, OrderTotal, ShopOrderPill } from "./checkout-parts";

const LEAD: Record<MyShopOrder["status"], string> = {
  pending: "The shop has your order and is checking it. You’ll get a notification with the answer. There’s nothing to pay yet.",
  approved: "The shop approved this order.",
  rejected: "The shop couldn’t take this order. Its items are back in your cart, so you can change them and check out again.",
  cancelled: "You cancelled this order before the shop answered. Its items went back to your cart.",
};

/** An order before it has a ticket: waiting for the shop, or not going ahead. */
export function ShopOrderView({ order: o }: { order: MyShopOrder }) {
  const waiting = o.status === "pending";
  return (
    <div className={pageShell}>
      <Link href="/orders" className="press -ml-2 mb-5 inline-flex items-center gap-1 rounded-full px-2 py-1.5 text-[0.9375rem] font-medium text-ink-2 hover:text-ink">
        <ChevronLeft aria-hidden="true" className="size-4" />
        Orders
      </Link>
      <header className="mb-8 sm:mb-10">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="voice-display tabular text-[clamp(2.25rem,5vw,3.5rem)]">Order {o.number}</h1>
          <ShopOrderPill status={o.status} />
        </div>
        <p className="mt-3 max-w-[56ch] text-[1.0625rem] leading-relaxed text-ink-2">{LEAD[o.status]}</p>
        <p className="tabular mt-2 text-[0.875rem] text-ink-2">Sent {ticketTime(o.createdAt)}</p>
      </header>

      {o.status === "rejected" && o.rejectReason && (
        <div className="mb-10 max-w-[46rem] rounded-2xl bg-ground-2 px-5 py-4 shadow-[inset_0_0_0_1px_var(--line)]">
          <p className="text-[0.875rem] font-semibold text-ink">From the shop</p>
          <p className="mt-1 whitespace-pre-line break-words text-[1rem] leading-relaxed text-ink">{o.rejectReason}</p>
        </div>
      )}

      <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-14">
        <div className="flex min-w-0 flex-col gap-12">
          <section aria-labelledby="order-items-title">
            <SectionTitle id="order-items-title" aside={<span className="tabular text-[0.9375rem] text-ink-2">{piecesLabel(piecesOf(o.lines))}</span>}>
              Items
            </SectionTitle>
            <OrderLines lines={o.lines} />
            <OrderTotal total={totalOf(o.lines)} />
          </section>
          {waiting && (
            <section aria-labelledby="order-details-title">
              <SectionTitle id="order-details-title">Your details</SectionTitle>
              <OrderDetailsForm orderId={o.id} kind={o.kind} initial={{ phone: o.phone, team: o.team ?? "", neededBy: o.neededBy ?? "", roster: o.roster ?? "" }} />
            </section>
          )}
        </div>
        <aside className="flex min-w-0 flex-col gap-12">
          {waiting ? (
            <>
              <section aria-labelledby="order-next-title">
                <SectionTitle id="order-next-title">What happens next</SectionTitle>
                <NextSteps kind={o.kind} />
                <div className="mt-6">
                  <CancelShopOrder orderId={o.id} number={o.number} />
                  <p className="mt-3 text-[0.875rem] leading-relaxed text-ink-2">You can cancel until the shop approves it.</p>
                </div>
              </section>
              <section aria-labelledby="order-shop-title">
                <SectionTitle id="order-shop-title">At the shop</SectionTitle>
                <ShopDetails />
              </section>
            </>
          ) : (
            <Link
              href="/cart"
              className="press inline-flex h-14 items-center justify-center rounded-full bg-action px-6 text-[1rem] font-semibold text-action-ink hover:bg-action-deep"
            >
              Go to your cart
            </Link>
          )}
        </aside>
      </div>
    </div>
  );
}

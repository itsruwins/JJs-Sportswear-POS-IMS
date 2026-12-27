import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { SectionTitle } from "@/features/customer/cart/components/cart-parts";
import { PageHeader, pageShell } from "@/features/customer/shell/components/page-parts";
import { piecesOf, SHOP_ORDERS_MIGRATION, totalOf, type ShopOrderKind, type ShopOrderLine } from "@/features/shared/orders/model";
import { piecesLabel } from "@/features/customer/cart/model";
import { CheckoutForm } from "./checkout-form";
import { NextSteps, OrderLines, OrderTotal } from "./checkout-parts";

/** Checkout: what's being ordered and for how much, the shop's questions, and what happens next. */
export function CheckoutView({
  kind,
  lines,
  phone,
  full,
  missing,
  trimmed,
}: {
  kind: ShopOrderKind;
  lines: ShopOrderLine[];
  phone: string;
  /** Three orders are already waiting. */
  full: boolean;
  missing: boolean;
  /** Something in the cart is short or sold out, so it isn't all here. */
  trimmed: boolean;
}) {
  const total = totalOf(lines);
  return (
    <div className={pageShell}>
      <Link href="/cart" className="press -ml-2 mb-5 inline-flex items-center gap-1 rounded-full px-2 py-1.5 text-[0.9375rem] font-medium text-ink-2 hover:text-ink">
        <ChevronLeft aria-hidden="true" className="size-4" />
        Cart
      </Link>
      <PageHeader title="Check out" sub="Send your order to the shop. It checks it first, then you pay." />

      {missing ? (
        <p role="alert" className="auth-alert max-w-[46rem] rounded-2xl px-5 py-4 text-[0.9375rem]">
          Checking out needs the latest database update ({SHOP_ORDERS_MIGRATION}). Ask the shop to run it.
        </p>
      ) : (
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-14">
          <div className="flex min-w-0 flex-col gap-12">
            <section aria-labelledby="checkout-items-title">
              <SectionTitle id="checkout-items-title" aside={<span className="tabular text-[0.9375rem] text-ink-2">{piecesLabel(piecesOf(lines))}</span>}>
                {kind === "design" ? "Made to order" : "Ready-made"}
              </SectionTitle>
              {trimmed && (
                <p className="mt-4 text-[0.9375rem] font-semibold text-ink">Only what’s in stock is listed here. Sold-out items stay in your cart.</p>
              )}
              <OrderLines lines={lines} />
              <OrderTotal total={total} />
            </section>
            <section aria-labelledby="checkout-details-title">
              <SectionTitle id="checkout-details-title">Your details</SectionTitle>
              <div className="mt-5">
                <CheckoutForm kind={kind} total={total} phone={phone} full={full} />
              </div>
            </section>
          </div>
          <aside className="min-w-0">
            <section aria-labelledby="checkout-next-title">
              <SectionTitle id="checkout-next-title">What happens next</SectionTitle>
              <NextSteps kind={kind} />
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

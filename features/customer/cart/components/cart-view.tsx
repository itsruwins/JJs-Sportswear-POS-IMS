"use client";

import { useOptimistic, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { formatPeso } from "@/features/shared/catalog/catalog";
import type { ShopOrderKind } from "@/features/shared/orders/model";
import { downPaymentOf } from "@/features/shared/tickets/model";
import { PageHeader, pageShell } from "@/features/customer/shell/components/page-parts";
import { setCartQuantity } from "@/features/customer/cart/actions";
import {
  CART_MIGRATION,
  cartSummary,
  designRuns,
  designSummary,
  isReadyLine,
  lineState,
  piecesLabel,
  type CartLine,
} from "@/features/customer/cart/model";
import { CheckoutButton } from "./checkout-button";
import { CartRow, DesignCard, SectionTitle, ShopDetails } from "./cart-parts";

import { Status } from '../utils/status-cart'
import {EmptyCart} from '../utils/empty-cart'

type Change = { line: CartLine; quantity: number };

/** The last lines taken out (one size, or a design's whole run), so a slip is one tap to undo. */
type Removed = { lines: CartLine[]; label: string };

export function CartView({
  lines,
  problem,
  guest = false,
}: {
  lines: CartLine[];
  problem: "missing" | "error" | null;
  /** Not logged in: the cart lives on this device, and checking out asks for an account. */
  guest?: boolean;
}) {
  const [shown, apply] = useOptimistic(lines, (state: CartLine[], changes: Change[]) =>
    changes.reduce((acc, { line, quantity }) => {
      if (quantity <= 0) return acc.filter((l) => l.variantId !== line.variantId);
      // Undo puts a removed line back at the end, where the saved cart will have it too.
      if (!acc.some((l) => l.variantId === line.variantId)) return [...acc, { ...line, quantity }];
      return acc.map((l) => (l.variantId === line.variantId ? { ...l, quantity } : l));
    }, state),
  );
  const [, startSaving] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [removed, setRemoved] = useState<Removed | null>(null);

  const changeAll = (changes: Change[], label?: string) => {
    setMessage(null);
    if (changes.every((c) => c.quantity <= 0) && label) setRemoved({ lines: changes.map((c) => c.line), label });
    else setRemoved(null);
    startSaving(async () => {
      apply(changes);
      for (const { line, quantity } of changes) {
        const r = await setCartQuantity(line.variantId, Math.max(0, quantity));
        if (!r.ok) {
          setMessage(r.message);
          return;
        }
        if (r.capped) setMessage(`Only ${r.quantity} left in that size and color, so your cart has ${r.quantity}.`);
      }
    });
  };
  const change = (line: CartLine, quantity: number) => {
    const label = line.item ? (line.item.madeToOrder ? `${line.item.name}, ${line.item.color}, size ${line.item.size}` : `${line.item.name}, ${line.item.size} · ${line.item.color}`) : "the item";
    changeAll([{ line, quantity }], quantity <= 0 ? label : undefined);
  };

  const undo = () => {
    if (!removed) return;
    const { lines: back } = removed;
    setRemoved(null);
    changeAll(back.map((line) => ({ line, quantity: line.quantity })));
  };

  const ready = shown.filter(isReadyLine);
  const runs = designRuns(shown);
  const { pieces, total } = cartSummary(ready);
  const designs = designSummary(runs);
  const both = ready.length > 0 && runs.length > 0;
  const needsLook = ready.filter((l) => lineState(l) === "short" || lineState(l) === "sold_out" || lineState(l) === "unavailable").length;

  return (
    <div className={pageShell}>
      <PageHeader
        title="Your cart"
        sub="Check out to send your order to the shop. Nothing is set aside until the shop approves it."
      />

      {problem ? (
        <p role="alert" className="auth-alert max-w-[46rem] rounded-2xl px-5 py-4 text-[0.9375rem]">
          {problem === "missing"
            ? `The cart needs the latest database update (${CART_MIGRATION}). Ask the shop to run it.`
            : "We couldn’t load your cart just now. Check your connection, then refresh the page."}
        </p>
      ) : shown.length === 0 ? (
        <>
          <Status message={message} removed={removed} onUndo={undo} />
          <EmptyCart guest={guest} />
        </>
      ) : (
        <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-14">
          <div className="flex min-w-0 flex-col gap-12">
            <Status message={message} removed={removed} onUndo={undo} first />

            {ready.length > 0 && (
              <section aria-labelledby="cart-ready-title" className="min-w-0">
                <SectionTitle
                  id="cart-ready-title"
                  aside={<span className="tabular text-[0.9375rem] text-ink-2">{piecesLabel(ready.reduce((n, l) => n + l.quantity, 0))}</span>}
                >
                  Ready-made
                </SectionTitle>
                {needsLook > 0 && (
                  <p className="mt-4 text-[0.9375rem] font-semibold text-ink">
                    {needsLook === 1 ? "One item changed since you added it." : `${needsLook} items changed since you added them.`} See below.
                  </p>
                )}
                <ul>
                  {ready.map((l) => (
                    <CartRow key={l.variantId} line={l} onQuantity={(q) => change(l, q)} />
                  ))}
                </ul>
              </section>
            )}

            {runs.length > 0 && (
              <section aria-labelledby="cart-designs-title" className="min-w-0">
                <SectionTitle id="cart-designs-title" aside={<span className="tabular text-[0.9375rem] text-ink-2">{piecesLabel(designs.pieces)}</span>}>
                  Made to order
                </SectionTitle>
                <ul>
                  {runs.map((r) => (
                    <DesignCard
                      key={r.key}
                      run={r}
                      onQuantity={change}
                      onRemove={() =>
                        changeAll(
                          r.lines.map((line) => ({ line, quantity: 0 })),
                          `${r.name}, ${r.style} (${piecesLabel(r.pieces)})`,
                        )
                      }
                    />
                  ))}
                </ul>
              </section>
            )}

            <Link
              href="/shop"
              className="press -mt-7 -ml-4 inline-flex h-11 items-center gap-1.5 self-start rounded-full px-4 text-[0.9375rem] font-semibold text-ink hover:bg-ground-2"
            >
              Keep shopping
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>

          <aside className="flex min-w-0 flex-col gap-12">
            <section aria-labelledby="cart-total-title">
              <SectionTitle id="cart-total-title">Your total</SectionTitle>

              {ready.length > 0 && (
                <div>
                  {both && <h3 className="mt-4 text-[0.9375rem] font-semibold text-ink">Ready-made</h3>}
                  <dl className="mt-1 text-[0.9375rem]">
                    <div className="flex items-baseline justify-between gap-3 py-2.5">
                      <dt className="text-ink-2">Pieces on the rack</dt>
                      <dd className="tabular text-ink">{pieces}</dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3 border-t border-line py-2.5">
                      <dt className="font-semibold text-ink">Total</dt>
                      <dd className="voice-board tabular text-[1.75rem] leading-none text-ink">{formatPeso(total)}</dd>
                    </div>
                  </dl>
                  {needsLook > 0 && <p className="mt-2 max-w-[38ch] text-[0.875rem] leading-relaxed text-ink-2">Sold-out pieces aren’t counted. They stay in your cart.</p>}
                  {!guest && (
                    <div className="mt-6">
                      <CheckoutLink kind="ready" both={both} disabled={pieces === 0} />
                    </div>
                  )}
                </div>
              )}

              {runs.length > 0 && (
                <div className={both ? "mt-10 border-t border-line pt-6" : ""}>
                  {both && <h3 className="text-[0.9375rem] font-semibold text-ink">Made to order</h3>}
                  <dl className="mt-1 text-[0.9375rem]">
                    <div className="flex items-baseline justify-between gap-3 py-2.5">
                      <dt className="text-ink-2">Pieces to make</dt>
                      <dd className="tabular text-ink">{designs.pieces}</dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3 border-t border-line py-2.5">
                      <dt className="font-semibold text-ink">Total</dt>
                      <dd className="voice-board tabular text-[1.75rem] leading-none text-ink">{formatPeso(designs.total)}</dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3 border-t border-line py-2.5">
                      <dt className="text-ink-2">At least half down</dt>
                      <dd className="tabular font-semibold text-ink">{formatPeso(downPaymentOf(designs.total))}</dd>
                    </div>
                  </dl>
                  <p className="mt-2 max-w-[38ch] text-[0.875rem] leading-relaxed text-ink-2">
                    You pay at least half once the shop approves your order, and the rest at pickup.
                  </p>
                  {!guest && (
                    <div className="mt-6">
                      <CheckoutLink kind="design" both={both} disabled={designs.pieces === 0} />
                    </div>
                  )}
                </div>
              )}

              {/* One way on for a visitor, whatever's in the cart: checking out comes after logging in. */}
              {guest && (
                <div className="mt-6">
                  <CheckoutButton disabled={pieces + designs.pieces === 0} />
                </div>
              )}
            </section>

            <section aria-labelledby="cart-shop-title">
              <SectionTitle id="cart-shop-title">At the shop</SectionTitle>
              <ShopDetails />
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}

/**
 * On to checkout with one part of the cart. Orange when it's the only one; ink when ready-made
 * and designs each have theirs, since the shop answers them separately.
 */
function CheckoutLink({ kind, both, disabled }: { kind: ShopOrderKind; both: boolean; disabled: boolean }) {
  const shape = "inline-flex h-14 w-full items-center justify-center gap-2 rounded-full px-6 text-[1rem] font-semibold";
  const text = both ? (kind === "design" ? "Check out designs" : "Check out ready-made") : "Check out";
  if (disabled) return <p className="text-[0.9375rem] font-semibold text-ink">Nothing here can be ordered right now.</p>;
  return (
    <Link href={`/checkout?for=${kind}`} className={`press ${shape} ${both ? "bg-ink text-ground hover:opacity-90" : "bg-action text-action-ink hover:bg-action-deep"}`}>
      {text}
      <ArrowRight aria-hidden="true" className="size-[1.125rem]" />
    </Link>
  );
}

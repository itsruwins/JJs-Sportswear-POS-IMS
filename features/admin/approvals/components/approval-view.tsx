import Link from "next/link";
import { ArrowLeft, Mail, MessageCircle, Phone } from "lucide-react";
import { formatPeso } from "@/features/shared/catalog/catalog";
import { PAY_DAYS, piecesOf, runsOf, totalOf } from "@/features/shared/orders/model";
import { downPaymentOf, ticketTime } from "@/features/shared/tickets/model";
import { firstNameOf } from "@/features/shared/chat/format";
import { OrderFlash } from "@/features/admin/orders/components/order-actions";
import { ago, personName, when } from "@/features/admin/orders/components/order-parts";
import { ProductThumb } from "@/features/admin/products/components/product-parts";
import type { ShopOrder } from "@/features/admin/approvals/data";
import { ApprovalActions } from "./approval-actions";
import { ShopOrderPill } from "./approval-parts";

function Section({ title, children, aside }: { title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="mt-10 first:mt-0">
      <div className="flex items-end justify-between gap-4 border-b border-line pb-3">
        <h2 className="voice-display text-[1.5rem]">{title}</h2>
        {aside}
      </div>
      <div className="pt-4">{children}</div>
    </section>
  );
}

const needed = (iso: string) =>
  new Intl.DateTimeFormat("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

/** Where the order stands once it's been answered. */
function Answer({ order: o }: { order: ShopOrder }) {
  const at = o.decidedAt ? ` ${when(o.decidedAt)}` : "";
  if (o.status === "approved") {
    const t = o.ticket;
    return (
      <>
        <p className="text-[1rem] font-semibold text-ink">
          {t ? (
            <>
              Ticket <span className="tabular">{t.code}</span>
            </>
          ) : (
            "Approved"
          )}
        </p>
        <p className="mt-1 text-[0.9375rem] text-ink-2">
          Approved by {o.decidedBy ?? "the owner"}
          {at}.{" "}
          {t?.status === "open"
            ? `The customer pays at least ${formatPeso(downPaymentOf(totalOf(o.lines)))} by ${ticketTime(t.expiresAt)}.`
            : t?.status === "paid"
              ? "Paid at the counter."
              : t?.status === "ordered"
                ? t.orderId
                  ? "Its payment, production, and pickup are on the order."
                  : "Taken as an order at the counter."
                : ""}
        </p>
        {t?.orderId && (
          <Link
            href={`/admin/orders/${t.orderId}`}
            className="press mt-3 inline-flex h-11 items-center rounded-xl bg-ink px-5 text-[0.9375rem] font-semibold text-ground hover:opacity-90"
          >
            Open the order
          </Link>
        )}
      </>
    );
  }
  return (
    <>
      <p className="text-[1rem] font-semibold text-ink">{o.status === "rejected" ? "Rejected" : "Cancelled by the customer"}</p>
      <p className="mt-1 whitespace-pre-line break-words text-[0.9375rem] text-ink-2">
        {o.status === "rejected" ? `By ${o.decidedBy ?? "the owner"}${at}. Told the customer: “${o.rejectReason}”` : `Cancelled${at}, before it was approved.`}
      </p>
    </>
  );
}

/** One checkout: who ordered what, whether the shop can supply it, and the owner's answer. */
export function ApprovalView({ order: o, isOwner, now, backView }: { order: ShopOrder; isOwner: boolean; now: Date; backView: string }) {
  const total = totalOf(o.lines);
  const pieces = piecesOf(o.lines);
  const waiting = o.status === "pending";
  const problems = waiting ? o.lines.filter((l) => l.problem) : [];
  const name = o.customer ? personName(o.customer) : "Customer";
  return (
    <div className="mx-auto max-w-[80rem] px-4 pt-8 sm:px-6 sm:pt-10 lg:px-10">
      <Link href={backView === "open" ? "/admin/orders" : `/admin/orders?view=${backView}`} className="press inline-flex items-center gap-1.5 py-1 text-[0.9375rem] font-semibold text-ink hover:underline">
        <ArrowLeft aria-hidden="true" className="size-4" />
        Orders
      </Link>

      <header className="mt-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h1 className="voice-display tabular text-[clamp(2rem,4.5vw,3rem)]">{o.number}</h1>
          <p className="mt-1.5 text-[0.9375rem] text-ink-2">
            {name} · checked out {when(o.createdAt)} ({ago(o.createdAt, now).toLowerCase()})
          </p>
        </div>
        <ShopOrderPill status={o.status} />
      </header>

      <OrderFlash orderId={o.id} />

      {!waiting && (
        <div className="mt-6 rounded-2xl bg-ground-2 px-5 py-4 shadow-[inset_0_0_0_1px_var(--line)]">
          <Answer order={o} />
        </div>
      )}

      <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-14">
        <div className="min-w-0">
          {waiting && (
            <Section title="Approve or reject">
              {isOwner ? (
                <>
                  {problems.length > 0 ? (
                    <p role="status" className="auth-alert mb-4 max-w-[60ch] rounded-xl px-4 py-3 text-[0.9375rem]">
                      The shop can’t supply {problems.length === 1 ? "one line" : `${problems.length} lines`} of this order right now (marked below), so it can’t be
                      approved. Restock it, or reject the order with a reason.
                    </p>
                  ) : (
                    <p className="mb-4 max-w-[60ch] text-[0.9375rem] leading-relaxed text-ink-2">
                      {o.kind === "design" ? "Check that you have the cloth and can make this design." : "Check that the items are on the rack. Approving sets them aside."} The
                      customer then gets a ticket and has {PAY_DAYS} days to pay at least {formatPeso(downPaymentOf(total))}, online or at the shop.
                    </p>
                  )}
                  <ApprovalActions id={o.id} blocked={problems.length > 0} />
                </>
              ) : (
                <p className="max-w-[60ch] text-[0.9375rem] text-ink-2">Waiting for the owner. Only the owner can approve or reject orders.</p>
              )}
            </Section>
          )}

          <Section
            title="Items"
            aside={
              <span className="tabular text-[0.9375rem] text-ink-2">
                {pieces} {pieces === 1 ? "piece" : "pieces"}
              </span>
            }
          >
            <ul className="-mt-4">
              {runsOf(o.lines).map((r) => {
                const { image, productId } = r.lines[0];
                return (
                  <li key={r.key} className="flex gap-4 border-b border-line py-4">
                    {/* Big enough to check the design against the cloth. */}
                    <div className="w-24 shrink-0 sm:w-40">
                      <ProductThumb src={image} name={r.name} size="lg" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-[1rem] font-semibold leading-snug text-ink">
                          {productId && isOwner ? (
                            <Link href={`/admin/products/${productId}`} className="hover:underline hover:underline-offset-4">
                              {r.name}
                            </Link>
                          ) : (
                            r.name
                          )}
                          {r.color && <span className="font-normal text-ink-2"> · {r.color}</span>}
                        </p>
                        <p className="tabular shrink-0 text-[1rem] font-semibold text-ink">{formatPeso(totalOf(r.lines))}</p>
                      </div>
                      <ul className="mt-2 flex flex-col gap-1 text-[0.9375rem]">
                        {r.lines.map((l, i) => (
                          <li key={i} className="tabular text-ink-2">
                            <span className="font-semibold text-ink">{l.size ?? "One size"}</span> × {l.quantity} at {formatPeso(l.price)}
                            {waiting && l.problem ? (
                              <span className="font-semibold text-ink"> · {l.problem}</span>
                            ) : waiting && l.stock !== null ? (
                              ` · ${l.stock} in stock`
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Section>

          {o.kind === "design" && (
            <Section title="Team details">
              {o.team || o.neededBy || o.roster ? (
                <dl className="-mt-3 text-[0.9375rem]">
                  {(
                    [
                      ["Team", o.team],
                      ["Needed by", o.neededBy && needed(o.neededBy)],
                      ["Names and numbers", o.roster],
                    ] as const
                  ).map(
                    ([term, value]) =>
                      value && (
                        <div key={term} className="grid gap-1 border-b border-line py-3 last:border-b-0 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
                          <dt className="text-ink-2">{term}</dt>
                          <dd className="whitespace-pre-line break-words text-ink">{value}</dd>
                        </div>
                      ),
                  )}
                </dl>
              ) : (
                <p className="text-[0.9375rem] text-ink-2">The customer hasn’t added any. Ask them about names and numbers if the design needs them.</p>
              )}
            </Section>
          )}
        </div>

        <aside className="min-w-0">
          <Section title="Customer">
            <p className="text-[1rem] font-semibold text-ink">{name}</p>
            {o.customer?.full_name && <p className="text-[0.875rem] text-ink-2">@{o.customer.username}</p>}
            <ul className="mt-2 flex flex-col text-[0.9375rem]">
              <li>
                <a href={`tel:${o.phone.replace(/[^\d+]/g, "")}`} className="tabular inline-flex min-h-11 items-center gap-2 text-ink hover:underline">
                  <Phone aria-hidden="true" className="size-4 text-ink-2" />
                  {o.phone}
                </a>
              </li>
              {o.customer?.email && (
                <li className="min-w-0">
                  <a href={`mailto:${o.customer.email}`} className="inline-flex min-h-11 max-w-full items-center gap-2 text-ink hover:underline">
                    <Mail aria-hidden="true" className="size-4 shrink-0 text-ink-2" />
                    <span className="truncate">{o.customer.email}</span>
                  </a>
                </li>
              )}
            </ul>
            {isOwner && o.customer && (
              <Link
                href={`/admin/chat/${o.customer.id}`}
                className="press mt-3 inline-flex h-11 items-center gap-2 rounded-xl px-4 text-[0.9375rem] font-semibold text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-ground-2"
              >
                <MessageCircle aria-hidden="true" className="size-4" />
                Message {firstNameOf(o.customer)}
              </Link>
            )}
          </Section>

          <Section title="Total">
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-[0.9375rem]">
              <dt className="text-ink-2">Total at checkout</dt>
              <dd className="voice-board tabular text-right text-[1.5rem] leading-none text-ink">{formatPeso(total)}</dd>
              <dt className="text-ink-2">Down payment (at least 50%)</dt>
              <dd className="tabular text-right text-ink">{formatPeso(downPaymentOf(total))}</dd>
            </dl>
          </Section>
        </aside>
      </div>
    </div>
  );
}

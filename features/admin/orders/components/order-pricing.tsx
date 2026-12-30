"use client";

import { useId, useRef, useState } from "react";
import { Check, LoaderCircle, Plus, X } from "lucide-react";
import { acceptOrder, changePrice, declineOrder } from "@/features/admin/orders/actions";
import { downPayment, type OrderItem } from "@/features/admin/orders/data";
import { formatPeso } from "@/features/shared/catalog/catalog";
import { PAY_DAYS } from "@/features/shared/orders/model";
import {
  cleanPriceLines,
  cleanReason,
  lineTotal,
  MAX_LINE_LABEL,
  MAX_PRICE_LINES,
  MAX_REASON,
  priceTotal,
  type PriceLine,
  type Pricing,
} from "@/features/shared/orders/pricing";
import { Outcome, ReasonDialog, useAction } from "./order-actions";

const primary = "press inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-action px-5 text-[0.9375rem] font-semibold text-action-ink hover:bg-action-deep disabled:opacity-50";
const outline = "press inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-[0.9375rem] font-semibold text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-ground-2 disabled:opacity-50";

/** A line as it's typed. A discount is typed as a plain amount and saved as a negative price. */
type Draft = { key: number; label: string; quantity: string; price: string; discount: boolean };

const typed = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

/** The saved lines, or one per garment ordered, so only the prices are left to type. */
function startLines(pricing: Pricing | null, items: OrderItem[]): Draft[] {
  if (pricing) {
    return pricing.lines.map((l, key) => ({ key, label: l.label, quantity: String(l.quantity), price: typed(Math.abs(l.price)), discount: l.price < 0 }));
  }
  const garments = new Map<string, Draft & { count: number }>();
  for (const i of items) {
    const id = `${i.garment}|${i.price ?? ""}`;
    const g = garments.get(id) ?? { key: garments.size, label: i.garment.slice(0, MAX_LINE_LABEL), quantity: "", price: i.price === null ? "" : typed(i.price), discount: false, count: 0 };
    g.count += i.quantity;
    garments.set(id, g);
  }
  const lines = [...garments.values()].slice(0, MAX_PRICE_LINES).map(({ count, ...g }) => ({ ...g, quantity: String(count) }));
  return lines.length ? lines : [{ key: 0, label: "", quantity: "1", price: "", discount: false }];
}

function toLine(d: Draft): PriceLine | null {
  const amount = d.price === "" ? NaN : Number(d.price.replaceAll(",", ""));
  const line = { label: d.label, quantity: d.discount ? 1 : Number(d.quantity || NaN), price: d.discount ? -amount : amount };
  return Number.isFinite(line.price) && Number.isInteger(line.quantity) && line.quantity > 0 ? line : null;
}

/** The lines, their total, and the reason: what both accepting an order and changing its price ask for. */
function usePricing(pricing: Pricing | null, items: OrderItem[]) {
  const [lines, setLines] = useState(() => startLines(pricing, items));
  const [reason, setReason] = useState("");
  const parsed = lines.map(toLine);
  const total = priceTotal(parsed.filter((l) => l !== null));
  const clean = parsed.every((l) => l !== null) ? cleanPriceLines(parsed) : null;
  return { lines, setLines, reason, setReason, total, clean, why: cleanReason(reason) };
}

function PricingFields({ form, reasonLabel, placeholder, note }: { form: ReturnType<typeof usePricing>; reasonLabel: string; placeholder: string; note?: string }) {
  const { lines, setLines, reason, setReason, total } = form;
  const id = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const edit = (key: number, patch: Partial<Draft>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const add = (discount: boolean) => {
    const key = Math.max(-1, ...lines.map((l) => l.key)) + 1;
    setLines([...lines, { key, label: discount ? "Discount" : "", quantity: "1", price: "", discount }]);
    // Straight to what's left to type.
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLInputElement>(`[data-line="${key}"] [data-${discount ? "price" : "label"}]`)?.focus());
  };
  const full = lines.length >= MAX_PRICE_LINES;

  return (
    <div className="@container">
      <p id={`${id}-lines`} className="text-[0.875rem] font-semibold text-ink">
        What the price is made of
      </p>
      {/* The fields name themselves to screen readers. */}
      <div aria-hidden="true" className="mt-2 hidden grid-cols-[minmax(0,1fr)_4.5rem_8rem_6.5rem_2.75rem] gap-2 text-[0.8125rem] text-ink-2 @lg:grid">
        <span>For</span>
        <span className="text-center">Quantity</span>
        <span>Price each</span>
        <span className="text-right">Line total</span>
      </div>
      <ul ref={listRef} aria-labelledby={`${id}-lines`} className="mt-2 flex flex-col gap-3 @lg:gap-2">
        {lines.map((l, i) => {
          const line = toLine(l);
          const name = l.label.trim() || `line ${i + 1}`;
          return (
            <li
              key={l.key}
              data-line={l.key}
              className="grid grid-cols-[4.5rem_minmax(0,1fr)_2.75rem] items-center gap-2 rounded-2xl p-2.5 shadow-[inset_0_0_0_1px_var(--line)] @lg:grid-cols-[minmax(0,1fr)_4.5rem_8rem_6.5rem_2.75rem] @lg:rounded-none @lg:p-0 @lg:shadow-none"
            >
              <input
                data-label
                aria-label={`Line ${i + 1}: what it’s for`}
                placeholder="For example: Rush fee"
                value={l.label}
                maxLength={MAX_LINE_LABEL}
                onChange={(e) => edit(l.key, { label: e.target.value })}
                className="auth-input col-span-2 px-3.5 @lg:col-span-1"
              />
              <button
                type="button"
                aria-label={`Remove ${name}`}
                disabled={lines.length === 1}
                onClick={() => {
                  setLines(lines.filter((x) => x.key !== l.key));
                  addRef.current?.focus();
                }}
                className="press grid size-11 place-items-center rounded-full text-ink-2 hover:bg-ground-2 hover:text-ink disabled:invisible @lg:order-last"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
              {l.discount ? (
                <span className="px-1 text-[0.8125rem] text-ink-2 @lg:text-center">Less</span>
              ) : (
                <input
                  aria-label={`Quantity for ${name}`}
                  inputMode="numeric"
                  autoComplete="off"
                  value={l.quantity}
                  onChange={(e) => edit(l.key, { quantity: e.target.value.replace(/\D/g, "").slice(0, 4) })}
                  className="auth-input tabular px-2 text-center"
                />
              )}
              <div className="relative">
                <span aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-2">
                  ₱
                </span>
                <input
                  data-price
                  aria-label={l.discount ? `Amount off for ${name}` : `Price of one for ${name}`}
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder={l.discount ? "Amount" : "Each"}
                  value={l.price}
                  onChange={(e) => edit(l.key, { price: e.target.value.replace(/[^\d.,]/g, "").slice(0, 12) })}
                  className="auth-input tabular pl-8 pr-3"
                />
              </div>
              <span className="tabular col-span-3 flex justify-between gap-3 px-1 text-[0.9375rem] text-ink @lg:col-span-1 @lg:block @lg:text-right">
                <span className="text-[0.8125rem] text-ink-2 @lg:sr-only">{l.discount ? "Taken off" : line ? `${line.quantity} × ${formatPeso(line.price)} each` : "Quantity × price each"}</span>
                {line ? formatPeso(lineTotal(line)) : "–"}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2">
        <button ref={addRef} type="button" aria-disabled={full} onClick={() => !full && add(false)} className={outline}>
          <Plus aria-hidden="true" className="size-4" />
          Add a line
        </button>
        <button type="button" aria-disabled={full} onClick={() => !full && add(true)} className={outline}>
          Add a discount
        </button>
      </div>
      {full && <p className="mt-2 text-[0.8125rem] text-ink-2">That’s the most lines a price can have ({MAX_PRICE_LINES}).</p>}

      <div aria-live="polite" className="mt-5 border-t border-line pt-3">
        <p className="flex items-baseline justify-between gap-4">
          <span className="text-[0.9375rem] font-semibold text-ink">Total price</span>
          <span className="voice-board tabular text-[1.75rem] leading-none text-ink">{formatPeso(total)}</span>
        </p>
        <p className="tabular mt-1.5 text-[0.8125rem] text-ink-2">
          {total > 0 ? `Down payment (50%): ${formatPeso(downPayment(total))}.` : "The lines have to add up to more than ₱0. The down payment is half."}
          {note && ` ${note}`}
        </p>
      </div>

      <label htmlFor={`${id}-reason`} className="mt-5 block text-[0.875rem] font-semibold text-ink">
        {reasonLabel}
      </label>
      <textarea
        id={`${id}-reason`}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={MAX_REASON}
        rows={3}
        required
        placeholder={placeholder}
        aria-describedby={`${id}-reason-hint`}
        className="auth-input auth-input-grow mt-2 min-h-24 resize-y px-4 py-3 leading-relaxed"
      />
      <p id={`${id}-reason-hint`} className="mt-1.5 text-[0.8125rem] text-ink-2">
        The customer reads this with the price.
      </p>
    </div>
  );
}

/** What's still missing, next to a button that can't be pressed yet. */
function Missing({ form }: { form: ReturnType<typeof usePricing> }) {
  if (form.clean && form.why) return null;
  return <p className="mt-2 text-[0.8125rem] text-ink-2">{!form.clean ? "Give every line a name, a quantity, and a price." : "Write the reason for the price."}</p>;
}

/** A new request: price it and accept, or decline with a reason. */
export function ReviewPanel({ id, items }: { id: string; items: OrderItem[] }) {
  const { busy, result, run } = useAction(id);
  const form = usePricing(null, items);
  const [declining, setDeclining] = useState(false);
  const { clean, why } = form;

  return (
    <div>
      <PricingFields
        form={form}
        reasonLabel="Reason for this price"
        placeholder="For example: full sublimation with names and numbers. The rush fee is for finishing before January 13."
        note={`The customer gets ${PAY_DAYS} days to pay it.`}
      />
      <div className="mt-4 flex flex-wrap gap-2.5">
        <button type="button" disabled={!clean || !why} aria-disabled={!!busy} onClick={() => clean && why && run("accept", () => acceptOrder(id, clean, why))} className={primary}>
          {busy === "accept" ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : <Check aria-hidden="true" className="size-4" strokeWidth={2.5} />}
          Accept order
        </button>
        <button type="button" aria-disabled={!!busy} onClick={() => setDeclining(true)} className={outline}>
          Decline
        </button>
      </div>
      <Missing form={form} />
      <Outcome result={result} />

      <ReasonDialog
        open={declining}
        title="Decline this order?"
        body="The customer sees your reason with the order. Declined orders can’t be reopened; they can place a new one."
        label="Why can’t the shop take it?"
        placeholder="For example: we can’t print metallic ink yet, but can do a matte gold."
        confirm="Decline order"
        onClose={() => setDeclining(false)}
        onConfirm={(reason) => run("decline", () => declineOrder(id, reason), { quiet: true })}
      />
    </div>
  );
}

function ChangePriceForm({ id, items, pricing, onSaved, onKeep }: { id: string; items: OrderItem[]; pricing: Pricing | null; onSaved: () => void; onKeep: () => void }) {
  const { busy, result, run } = useAction(id);
  const form = usePricing(pricing, items);
  const { clean, why } = form;
  const save = async () => {
    if (!clean || !why) return;
    const r = await run("price", () => changePrice(id, clean, why));
    if (r.ok) onSaved();
  };
  return (
    <div>
      <PricingFields
        form={form}
        reasonLabel="Reason for the new price"
        placeholder="For example: thicker fabric, as you asked."
      />
      <div className="mt-4 flex flex-wrap gap-2.5">
        <button type="button" disabled={!clean || !why} aria-disabled={!!busy} onClick={save} className={primary}>
          {busy === "price" && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}
          Save price
        </button>
        <button type="button" aria-disabled={!!busy} onClick={() => !busy && onKeep()} className={outline}>
          Keep the old price
        </button>
      </div>
      <Missing form={form} />
      <Outcome result={result} />
    </div>
  );
}

/** An accepted order's price can still change until production starts. The customer is told why. */
export function ChangePrice({ id, items, pricing, waiting }: { id: string; items: OrderItem[]; pricing: Pricing | null; /** A receipt is being checked: it was paid against the current price. */ waiting: boolean }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  if (waiting) return <p className="text-[0.8125rem] text-ink-2">Check the customer’s receipt first. After that, the price can still change until production starts.</p>;
  if (open) {
    return (
      <ChangePriceForm
        id={id}
        items={items}
        pricing={pricing}
        // The page's outcome line takes the focus after a save.
        onSaved={() => setOpen(false)}
        onKeep={() => {
          setOpen(false);
          requestAnimationFrame(() => buttonRef.current?.focus({ preventScroll: true }));
        }}
      />
    );
  }
  return (
    <div>
      <button ref={buttonRef} type="button" onClick={() => setOpen(true)} className={outline}>
        Change price
      </button>
      <p className="mt-2 text-[0.8125rem] text-ink-2">Until production starts. The customer is told the new price and your reason.</p>
    </div>
  );
}

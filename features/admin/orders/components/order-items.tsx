"use client";

import { useEffect, useId, useRef, useState } from "react";
import { LoaderCircle, Minus, Pencil, Plus, Search, X } from "lucide-react";
import { changeItems, findItems, type ItemChoice } from "@/features/admin/orders/actions";
import type { OrderItem } from "@/features/admin/orders/data";
import { formatPeso, sortSizes } from "@/features/shared/catalog/catalog";
import type { OrderKind } from "@/features/shared/orders/model";
import { useAction } from "./order-actions";

const outline = "press inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-[0.9375rem] font-semibold text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-ground-2 disabled:opacity-50";
const inkBtn = "press inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-ink px-5 text-[0.9375rem] font-semibold text-ground hover:opacity-90 disabled:opacity-50";
const step = "press grid size-11 place-items-center rounded-full text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-ground-2 disabled:opacity-40";

type Line = { variantId: string; name: string; size: string | null; color: string | null; price: number; quantity: number; added: boolean };
type Found = { name: string; choices: ItemChoice[] };

const linesOf = (items: OrderItem[]): Line[] =>
  items.flatMap((i) => (i.variantId ? [{ variantId: i.variantId, name: i.garment, size: i.size, color: i.color, price: i.price ?? 0, quantity: i.quantity, added: false }] : []));
const detail = (l: { size: string | null; color: string | null }) => [l.size, l.color].filter(Boolean).join(" · ") || "One size";

/** Owner: change a checked-out order's items at the counter. Its own items keep their checkout price; added ones take today's. */
export function ChangeItems({ orderId, kind, items, paid }: { orderId: string; kind: OrderKind; items: OrderItem[]; paid: number }) {
  const { run } = useAction(orderId);
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const ids = { title: useId(), search: useId() };
  const [lines, setLines] = useState<Line[]>([]);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ for: string; items: Found[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const needle = query.trim();
  const searching = needle.length >= 2 && found?.for !== needle;

  // Search a moment after typing stops; an answer for an older search is dropped.
  useEffect(() => {
    if (needle.length < 2) return;
    let live = true;
    const t = window.setTimeout(async () => {
      try {
        const r = await findItems(kind, needle);
        if (!live) return;
        setFound({ for: needle, items: r.ok ? r.items : [] });
        if (!r.ok) setError(r.message);
      } catch {
        if (!live) return;
        setFound({ for: needle, items: [] });
        setError("We couldn’t load the items. Check the connection and try again.");
      }
    }, 300);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [needle, kind]);

  const before = Math.round(items.reduce((s, i) => s + i.quantity * (i.price ?? 0), 0) * 100) / 100;
  const total = Math.round(lines.reduce((s, l) => s + l.quantity * l.price, 0) * 100) / 100;
  const gone = items.length - linesOf(items).length;
  const original = linesOf(items);
  const same = gone === 0 && lines.length === original.length && lines.every((l) => original.some((o) => o.variantId === l.variantId && o.quantity === l.quantity));
  const problem = lines.length === 0 ? "Keep at least one item. To stop the whole order, cancel it instead." : total < paid ? `The total can’t be less than the ${formatPeso(paid)} already paid.` : "";

  const open = () => {
    setLines(linesOf(items));
    setQuery("");
    setError("");
    dialog.current?.showModal();
    // Not the search field: that would bring up the keyboard over the items on a phone.
    title.current?.focus();
  };
  const setQty = (variantId: string, quantity: number) => {
    setError("");
    setLines((ls) => (quantity < 1 ? ls.filter((l) => l.variantId !== variantId) : ls.map((l) => (l.variantId === variantId ? { ...l, quantity: Math.min(99, quantity) } : l))));
  };
  const add = (c: ItemChoice) => {
    setError("");
    setLines((ls) => {
      if (ls.some((l) => l.variantId === c.variantId)) return ls.map((l) => (l.variantId === c.variantId ? { ...l, quantity: Math.min(99, l.quantity + 1) } : l));
      // An item taken off and put back keeps its checkout price, as the database does.
      const was = original.find((o) => o.variantId === c.variantId);
      return [...ls, { variantId: c.variantId, name: c.name, size: c.size, color: c.color, price: was?.price ?? c.price, quantity: 1, added: !was }];
    });
  };
  const save = async () => {
    if (busy || same || problem) return;
    setBusy(true);
    setError("");
    const r = await run("items", () => changeItems(orderId, lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity }))), { quiet: true });
    setBusy(false);
    if (r.ok || ("stale" in r && r.stale)) dialog.current?.close();
    else setError(r.message);
  };

  return (
    <>
      <button type="button" onClick={open} className={outline}>
        <Pencil aria-hidden="true" className="size-4" />
        Change items
      </button>
      <dialog ref={dialog} className="auth-dialog" aria-labelledby={ids.title} onCancel={(e) => busy && e.preventDefault()}>
        <div className="auth-sheet px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 sm:px-7 sm:pb-7">
          <h2 ref={title} tabIndex={-1} id={ids.title} className="voice-display text-[1.875rem] outline-none">
            Change items
          </h2>
          <p className="mt-2 text-[0.9375rem] leading-relaxed text-ink-2">Items already on the order keep their checkout price. Added items use today’s price. The customer is told the new total.</p>

          <ul className="mt-4 border-t border-line">
            {lines.map((l) => (
              <li key={l.variantId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line py-3">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="text-[0.9375rem] font-semibold leading-snug text-ink">{l.name}</p>
                  <p className="tabular text-[0.875rem] text-ink-2">
                    {detail(l)} · {formatPeso(l.price)}
                    {l.added && " · Added"}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button type="button" onClick={() => setQty(l.variantId, l.quantity - 1)} disabled={busy} aria-label={l.quantity === 1 ? `Remove ${l.name}, ${detail(l)}` : `One less ${l.name}, ${detail(l)}`} className={step}>
                    {l.quantity === 1 ? <X aria-hidden="true" className="size-4" /> : <Minus aria-hidden="true" className="size-4" />}
                  </button>
                  <span aria-live="polite" className="tabular w-8 text-center text-[1rem] font-semibold text-ink">
                    {l.quantity}
                  </span>
                  <button type="button" onClick={() => setQty(l.variantId, l.quantity + 1)} disabled={busy || l.quantity >= 99} aria-label={`One more ${l.name}, ${detail(l)}`} className={step}>
                    <Plus aria-hidden="true" className="size-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {gone > 0 && <p className="mt-3 text-[0.875rem] text-ink-2">{gone === 1 ? "One item was" : `${gone} items were`} deleted from the shop’s products. Saving takes {gone === 1 ? "it" : "them"} off the order.</p>}

          <label htmlFor={ids.search} className="mt-5 block text-[0.875rem] font-semibold text-ink">
            Add an item
          </label>
          <div className="relative mt-1.5">
            <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 size-[1.125rem] -translate-y-1/2 text-ink-2" />
            <input id={ids.search} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={kind === "made" ? "Design name" : "Product name"} autoComplete="off" className="auth-input pl-11 pr-4" />
          </div>
          <div aria-live="polite">
            {searching && <p className="mt-3 text-[0.875rem] text-ink-2">Looking…</p>}
            {!searching && needle.length >= 2 && found?.items.length === 0 && <p className="mt-3 text-[0.875rem] text-ink-2">Nothing matches “{needle}”.</p>}
          </div>
          {!searching && needle.length >= 2 && (
            <ul className="mt-3 flex flex-col gap-4">
              {found?.items.map((p) => {
                const order = sortSizes(p.choices.map((c) => c.size ?? ""));
                const choices = [...p.choices].sort((a, b) => (a.color ?? "").localeCompare(b.color ?? "") || order.indexOf(a.size ?? "") - order.indexOf(b.size ?? ""));
                return (
                  <li key={p.choices[0].variantId}>
                    <p className="text-[0.9375rem] font-semibold text-ink">{p.name}</p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {choices.map((c) => (
                        <button
                          key={c.variantId}
                          type="button"
                          onClick={() => add(c)}
                          disabled={busy || c.stock === 0}
                          className="press tabular inline-flex min-h-11 items-center rounded-full px-3.5 text-[0.875rem] text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-ground-2 disabled:opacity-45"
                        >
                          <span className="font-semibold">{detail(c)}</span>
                          <span className="ml-1.5 text-ink-2">
                            {formatPeso(c.price)}
                            {c.stock !== null && (c.stock === 0 ? " · none left" : ` · ${c.stock} left`)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <dl className="mt-6 flex items-baseline justify-between gap-3 border-t border-line pt-4">
            <dt className="font-semibold text-ink">New total{total !== before && <span className="tabular font-normal text-ink-2"> (was {formatPeso(before)})</span>}</dt>
            <dd className="voice-board tabular text-[1.5rem] leading-none text-ink">{formatPeso(total)}</dd>
          </dl>
          <div role="alert">{(error || problem) && <p className="auth-alert mt-4 rounded-xl px-4 py-3 text-[0.9375rem]">{error || problem}</p>}</div>
          <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => dialog.current?.close()} disabled={busy} className={outline}>
              Go back
            </button>
            <button type="button" onClick={save} disabled={same || !!problem} aria-disabled={busy} className={inkBtn}>
              {busy && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}
              Save changes
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}

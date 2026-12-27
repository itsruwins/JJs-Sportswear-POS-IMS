"use client";

import { useRef, useState, useTransition } from "react";
import { Check, LoaderCircle, X } from "lucide-react";
import type { ShopOrderKind } from "@/features/shared/orders/model";
import { cancelOrder, updateOrder } from "@/features/customer/checkout/actions";
import { checkDetails, cleanDetails, type CheckoutDetails, type CheckoutErrors } from "@/features/customer/checkout/validation";
import { CheckoutFields } from "./checkout-fields";

/** The details on an order the shop hasn't answered, still the customer's to change. */
export function OrderDetailsForm({ orderId, kind, initial }: { orderId: string; kind: ShopOrderKind; initial: CheckoutDetails }) {
  const [draft, setDraft] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [errors, setErrors] = useState<CheckoutErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  const [saving, startSaving] = useTransition();
  const next = cleanDetails(draft);
  const dirty = (Object.keys(next) as (keyof CheckoutDetails)[]).some((k) => next[k] !== saved[k]);

  const save = () => {
    if (saving || !dirty) return;
    const found = checkDetails(next);
    setErrors(found);
    setProblem(null);
    if (Object.keys(found).length) return;
    startSaving(async () => {
      try {
        const r = await updateOrder(orderId, next);
        if (r.ok) {
          setDraft(next);
          setSaved(next);
          setJustSaved(true);
        } else {
          setErrors(r.errors ?? {});
          setProblem(r.errors ? null : r.message);
        }
      } catch {
        setProblem("We couldn’t save that. Check your connection and try again.");
      }
    });
  };

  return (
    <form
      noValidate
      className="mt-5"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <CheckoutFields
        design={kind === "design"}
        draft={draft}
        errors={errors}
        onEdit={(patch) => {
          setDraft((d) => ({ ...d, ...patch }));
          setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !(k in patch))));
          setProblem(null);
          setJustSaved(false);
        }}
      />
      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="submit"
          disabled={!dirty || saving}
          className="press inline-flex h-12 items-center justify-center gap-2 rounded-full px-6 text-[0.9375rem] font-semibold text-ink shadow-[inset_0_0_0_1.5px_var(--ink)] hover:bg-ground-2 disabled:text-ink-2 disabled:shadow-[inset_0_0_0_1px_var(--line)] disabled:hover:bg-transparent"
        >
          {saving && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}
          {saving ? "Saving…" : "Save changes"}
        </button>
        <p aria-live="polite" className="text-[0.9375rem]">
          {problem ? (
            <span className="font-semibold text-ink">{problem}</span>
          ) : justSaved && !dirty ? (
            <span className="inline-flex items-center gap-1.5 text-ink-2">
              <Check aria-hidden="true" className="size-4 text-ink" strokeWidth={2.5} />
              Saved.
            </span>
          ) : null}
        </p>
      </div>
    </form>
  );
}

/** Cancel an order the shop hasn't answered. Its items go back to the cart, so nothing is lost. */
export function CancelShopOrder({ orderId, number }: { orderId: string; number: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, startBusy] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const close = () => {
    if (!busy) dialog.current?.close();
  };
  const confirm = () => {
    if (busy) return;
    setProblem(null);
    startBusy(async () => {
      try {
        const r = await cancelOrder(orderId);
        if (r.ok) dialog.current?.close();
        else setProblem(r.message);
      } catch {
        setProblem("We couldn’t cancel it. Check your connection and try again.");
      }
    });
  };
  return (
    <>
      <button
        type="button"
        onClick={() => dialog.current?.showModal()}
        className="press inline-flex h-12 w-full items-center justify-center rounded-full px-6 text-[0.9375rem] font-semibold text-ink shadow-[inset_0_0_0_1.5px_var(--ink)] hover:bg-ground-2"
      >
        Cancel order
      </button>
      <dialog
        ref={dialog}
        className="auth-dialog"
        aria-labelledby="cancel-order-title"
        onCancel={(e) => busy && e.preventDefault()}
        onClick={(e) => e.target === e.currentTarget && close()}
      >
        <div className="auth-sheet px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 sm:px-7 sm:pb-7">
          <div className="flex items-start justify-between gap-4">
            <h2 id="cancel-order-title" className="voice-display text-[1.875rem]">
              Cancel this order?
            </h2>
            <button type="button" onClick={close} className="press -mr-2 -mt-1 grid size-11 place-items-center rounded-full text-ink-2 hover:bg-ground-2 hover:text-ink">
              <X aria-hidden="true" className="size-5" />
              <span className="sr-only">Keep the order</span>
            </button>
          </div>
          <p className="mt-3 text-[0.9375rem] leading-relaxed text-ink-2">
            The shop won’t see <span className="tabular font-semibold text-ink">{number}</span> as waiting anymore. Its items go back to your cart.
          </p>
          <div role="alert">{problem && <p className="auth-alert mt-4 rounded-xl px-4 py-3 text-[0.9375rem]">{problem}</p>}</div>
          <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={close}
              data-autofocus
              className="press inline-flex h-12 items-center justify-center rounded-xl px-5 text-[1rem] font-semibold text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-ground-2"
            >
              Keep it
            </button>
            <button
              type="button"
              onClick={confirm}
              disabled={busy}
              className="press inline-flex h-12 items-center justify-center rounded-xl bg-ink px-5 text-[1rem] font-semibold text-ground hover:opacity-90 disabled:opacity-70"
            >
              {busy ? "Cancelling…" : "Cancel order"}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}

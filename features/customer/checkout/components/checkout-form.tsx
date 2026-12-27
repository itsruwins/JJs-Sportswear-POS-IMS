"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { uuid } from "@/lib/uuid";
import { MAX_WAITING, type ShopOrderKind } from "@/features/shared/orders/model";
import { placeOrder } from "@/features/customer/checkout/actions";
import { checkDetails, cleanDetails, type CheckoutDetails, type CheckoutErrors } from "@/features/customer/checkout/validation";
import { CheckoutFields } from "./checkout-fields";

/** The details the shop needs, and the one button that sends the order. */
export function CheckoutForm({ kind, total, phone, full }: { kind: ShopOrderKind; total: number; phone: string; full: boolean }) {
  const [draft, setDraft] = useState<CheckoutDetails>({ phone, team: "", neededBy: "", roster: "" });
  const [errors, setErrors] = useState<CheckoutErrors>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, startSending] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  // One id for this checkout: a second tap, or a retry after a lost reply, can't make a second order.
  const requestId = useRef<string | null>(null);

  const show = (e: CheckoutErrors, message: string | null) => {
    setErrors(e);
    setProblem(message);
    if (Object.keys(e).length) requestAnimationFrame(() => form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
  };
  const send = () => {
    if (sending || full) return;
    const details = cleanDetails(draft);
    const found = checkDetails(details);
    show(found, null);
    if (Object.keys(found).length) return;
    requestId.current ??= uuid();
    const id = requestId.current;
    startSending(async () => {
      try {
        const r = await placeOrder(kind, total, details, id);
        // Sending opens the order; only a refusal comes back.
        if (r && !r.ok) show(r.errors ?? {}, r.errors ? null : r.message);
      } catch (e) {
        // The redirect to the order travels as an error that Next has to receive.
        unstable_rethrow(e);
        setProblem("We couldn’t reach the shop. Check your connection and send again. It won’t be ordered twice.");
      }
    });
  };

  return (
    <form
      ref={form}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        send();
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
        }}
      />
      <div className="mt-8">
        {full && (
          <p className="auth-alert mb-4 max-w-[46rem] rounded-2xl px-5 py-4 text-[0.9375rem]">
            You already have {MAX_WAITING} orders waiting for the shop. You can send this one after one of them is answered.{" "}
            <Link href="/orders" className="font-semibold underline underline-offset-4">
              See your orders
            </Link>
          </p>
        )}
        <div role="alert">
          {problem && <p className="auth-alert mb-4 max-w-[46rem] rounded-2xl px-5 py-4 text-[0.9375rem]">{problem}</p>}
        </div>
        <button
          type="submit"
          disabled={full}
          aria-busy={sending || undefined}
          className="press inline-flex h-14 w-full items-center justify-center gap-2 rounded-full bg-action px-8 text-[1rem] font-semibold text-action-ink hover:bg-action-deep disabled:bg-ground-2 disabled:text-ink-2 disabled:shadow-[inset_0_0_0_1px_var(--line)] sm:w-auto"
        >
          {sending && <LoaderCircle aria-hidden="true" className="size-[1.125rem] animate-spin" />}
          {sending ? "Sending your order…" : "Send order to the shop"}
        </button>
        <p className="mt-3 max-w-[52ch] text-[0.875rem] leading-relaxed text-ink-2">
          You don’t pay anything now. You can cancel until the shop approves it.
        </p>
      </div>
    </form>
  );
}

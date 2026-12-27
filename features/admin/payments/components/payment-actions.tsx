"use client";

import { uuid } from "@/lib/uuid";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Check, ImagePlus, LoaderCircle, Plus, X } from "lucide-react";
import {
  checkCounterPayment,
  overrideRule,
  readPaymentScreenshot,
  recordPayment,
  recordRefund,
  rejectPayment,
  verifyPayment,
  type ScreenshotReading,
} from "@/features/admin/payments/actions";
import { Outcome, ReasonDialog, useAction } from "@/features/admin/orders/components/order-actions";
import { prepareForUpload } from "@/features/shared/photos/prepare-upload";
import { formatPeso } from "@/features/shared/catalog/catalog";
import type { RefundMethod } from "@/features/admin/payments/data";
import { cleanReference, digitsOnly, formatReference, referenceFits, referenceLength, type PaymentProvider } from "@/features/shared/payments/model";
import { createClient } from "@/lib/supabase/client";

const primary = "press inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-action px-5 text-[0.9375rem] font-semibold text-action-ink hover:bg-action-deep disabled:opacity-50";
const outline = "press inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-[0.9375rem] font-semibold text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-ground-2 disabled:opacity-50";
const inkBtn = "press inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-ink px-5 text-[0.9375rem] font-semibold text-ground hover:opacity-90 disabled:opacity-50";
const chip = "press tabular inline-flex h-9 items-center rounded-full px-3 text-[0.875rem] font-semibold text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-ground-2";
const parseAmount = (s: string) => {
  const n = Number(s.replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};

function MethodSwitch<M extends string>({ method, onMethod, options, label = "How they paid" }: { method: M; onMethod: (m: M) => void; options: readonly (readonly [M, string])[]; label?: string }) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-2 gap-1 rounded-xl bg-ground-2 p-1 shadow-[inset_0_0_0_1px_var(--line)]">
      {options.map(([m, text]) => (
        <button
          key={m}
          type="button"
          aria-pressed={method === m}
          onClick={() => onMethod(m)}
          className={`press h-10 rounded-lg text-[0.9375rem] font-semibold ${method === m ? "bg-ink text-ground" : "text-ink-2 hover:text-ink"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** A native dialog that opens with `open` and stays put while something is saving. */
function useSheet(open: boolean, busy: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  const busyRef = useRef(busy);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);
  return {
    ref,
    props: {
      onCancel: (e: React.SyntheticEvent) => busyRef.current && e.preventDefault(),
      onClose: () => {
        if (busyRef.current) ref.current?.showModal();
        else if (open) onClose();
      },
    },
  };
}

const PAY_OPTIONS = [
  ["cash", "Cash"],
  ["e_payment", "E-payment"],
] as const;
const REFUND_OPTIONS = [
  ["cash", "Cash"],
  ["gcash", "GCash"],
] as const;

/** Record money the shop received for an order: cash, or an e-payment with its provider, reference, and an optional screenshot. */
export function RecordPayment({
  orderId,
  customerId,
  due,
  downLeft,
  providers,
  waiting = 0,
  waitingId = null,
}: {
  orderId: string;
  customerId: string;
  due: number;
  downLeft: number;
  /** Every active provider: staff record e-payments through any of them. */
  providers: PaymentProvider[];
  /** Customer payments not yet reviewed; recording more money can leave them unverifiable. */
  waiting?: number;
  waitingId?: string | null;
}) {
  const ids = { amount: useId(), ref: useId(), note: useId() };
  const fileRef = useRef<HTMLInputElement>(null);
  const { run } = useAction(orderId);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"cash" | "e_payment">("cash");
  const [code, setCode] = useState(providers[0]?.code ?? "");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const { ref: sheetRef, props: sheetProps } = useSheet(open, busy, () => setOpen(false));
  const value = parseAmount(amount);
  const provider = providers.find((p) => p.code === code) ?? null;
  const length = provider ? referenceLength(provider) : null;
  const numeric = provider ? digitsOnly(provider) : true;
  const typed = cleanReference(reference).length;
  // Quick amounts leave out what the customer already sent for review.
  const rest = Math.max(0, Math.round((due - waiting) * 100) / 100);
  const downOpen = Math.max(0, Math.round((downLeft - waiting) * 100) / 100);
  const ready = value > 0 && value <= due && (method === "cash" || (!!provider && referenceFits(provider, reference)));

  const reset = () => {
    setAmount("");
    setMethod("cash");
    setReference("");
    setNote("");
    setFile(null);
    setError("");
  };

  const save = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    let proofPath: string | null = null;
    if (method === "e_payment" && file) {
      try {
        const { blob, ext, type } = await prepareForUpload(file);
        proofPath = `${customerId}/${orderId}/${uuid()}.${ext}`;
        const { error: upErr } = await createClient().storage.from("payment-proofs").upload(proofPath, blob, { contentType: type, upsert: false });
        if (upErr) throw new Error("The screenshot didn’t upload. Try again, or record the payment without it.");
      } catch (e) {
        setBusy(false);
        setError(e instanceof Error && e.message ? e.message : "That file couldn’t be read. Use a JPG, PNG, or WebP screenshot.");
        return;
      }
    }
    const r = await run(
      "record",
      () => recordPayment(orderId, value, method, method === "e_payment" ? code : null, method === "e_payment" ? cleanReference(reference) : "", proofPath, note),
      { quiet: true },
    );
    setBusy(false);
    if (r.ok || ("stale" in r && r.stale)) {
      reset();
      setOpen(false);
    } else setError(r.message);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          reset();
          setOpen(true);
        }}
        // A receipt waiting for review is the next step, not more money.
        className={waiting > 0 ? outline : primary}
      >
        <Plus aria-hidden="true" className="size-4" strokeWidth={2.5} />
        Record a payment
      </button>
      <dialog ref={sheetRef} className="auth-dialog" aria-labelledby={`${ids.amount}-title`} {...sheetProps}>
        <form
          className="auth-sheet px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 sm:px-7 sm:pb-7"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <h2 id={`${ids.amount}-title`} className="voice-display text-[1.875rem]">
            Record a payment
          </h2>
          <p className="mt-2 text-[0.9375rem] text-ink-2">
            Money the shop has received. It counts as verified straight away, and the customer is told. Still due: <span className="tabular font-semibold text-ink">{formatPeso(due)}</span>.
          </p>
          {waiting > 0 && (
            <p className="mt-3 rounded-xl bg-ground-2 px-4 py-3 text-[0.875rem] text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]">
              The customer also sent <span className="tabular font-semibold text-ink">{formatPeso(waiting)}</span> that’s waiting for review.{" "}
              {waitingId ? (
                <Link href={`/admin/payments/${waitingId}`} className="font-semibold text-ink underline underline-offset-2">
                  Check it first
                </Link>
              ) : (
                "Check it first"
              )}
              , so the same money isn’t counted twice.
            </p>
          )}

          <label htmlFor={ids.amount} className="mt-5 block text-[0.875rem] font-semibold text-ink">
            Amount received
          </label>
          <div className="relative mt-1.5 max-w-[16rem]">
            <span aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[1rem] text-ink-2">
              ₱
            </span>
            <input
              id={ids.amount}
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ""))}
              aria-invalid={value > due || undefined}
              aria-describedby={`${ids.amount}-over`}
              className="auth-input tabular pl-9 pr-4 text-[1.125rem]"
            />
          </div>
          {rest > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {downOpen > 0 && downOpen < rest && (
                <button type="button" onClick={() => setAmount(String(downOpen))} className={chip}>
                  {waiting > 0 ? "Rest of down payment" : "Down payment"} {formatPeso(downOpen)}
                </button>
              )}
              <button type="button" onClick={() => setAmount(String(rest))} className={chip}>
                {waiting > 0 ? "The rest" : downOpen > 0 && downOpen < rest ? "Full amount" : "Balance"} {formatPeso(rest)}
              </button>
            </div>
          )}
          <p id={`${ids.amount}-over`} aria-live="polite" className="mt-1.5 text-[0.8125rem] font-semibold text-ink empty:hidden">
            {value > due ? `That’s more than the ${formatPeso(due)} still due.` : ""}
          </p>

          <p className="mt-5 text-[0.875rem] font-semibold text-ink">How they paid</p>
          <div className="mt-1.5">
            <MethodSwitch method={method} onMethod={setMethod} options={PAY_OPTIONS} />
          </div>

          {method === "e_payment" && (
            <div role="group" aria-label="Paid with" className="mt-3 flex flex-wrap gap-1.5">
              {providers.map((p) => (
                <button
                  key={p.code}
                  type="button"
                  aria-pressed={p.code === code}
                  onClick={() => {
                    if (p.code !== code) setReference("");
                    setCode(p.code);
                  }}
                  className={`press inline-flex h-9 items-center rounded-full px-3 text-[0.875rem] font-semibold ${
                    p.code === code ? "bg-ink text-ground" : "text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-ground-2"
                  }`}
                >
                  {p.name}
                </button>
              ))}
            </div>
          )}

          {method === "e_payment" && provider && (
            <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <div>
                <label htmlFor={ids.ref} className="text-[0.875rem] font-semibold text-ink">
                  {provider.name} reference number
                </label>
                <input
                  id={ids.ref}
                  inputMode={numeric ? "numeric" : "text"}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  value={numeric ? formatReference(provider.code, reference) : reference}
                  onChange={(e) =>
                    setReference(
                      numeric ? e.target.value.replace(/\D/g, "").slice(0, length ?? 40) : e.target.value.toUpperCase().replace(/[^A-Z0-9 -]/g, "").slice(0, 60),
                    )
                  }
                  aria-describedby={`${ids.ref}-hint`}
                  className="auth-input tabular mt-1.5 px-4 text-[1.0625rem] tracking-[0.02em]"
                />
                <p id={`${ids.ref}-hint`} className="mt-1 text-[0.8125rem] text-ink-2">
                  {provider.hint}
                  {length ? ` (${typed}/${length})` : ""}
                </p>
              </div>
              <div className="sm:pb-6">
                <button type="button" onClick={() => fileRef.current?.click()} className={`${outline} h-11`}>
                  <ImagePlus aria-hidden="true" className="size-4" />
                  {file ? "Change screenshot" : "Add screenshot"}
                </button>
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </div>
              {file && (
                <p className="flex items-center gap-2 text-[0.8125rem] text-ink-2 sm:col-span-2">
                  <span className="truncate">{file.name}</span>
                  <button type="button" onClick={() => setFile(null)} aria-label="Remove screenshot" className="press grid size-7 place-items-center rounded-full hover:text-ink">
                    <X aria-hidden="true" className="size-4" />
                  </button>
                </p>
              )}
            </div>
          )}

          <label htmlFor={ids.note} className="mt-5 block text-[0.875rem] font-semibold text-ink">
            Note <span className="font-normal text-ink-2">(optional)</span>
          </label>
          <input
            id={ids.note}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
            placeholder="For example: paid by the coach at the counter."
            className="auth-input mt-1.5 px-4"
          />

          {error && (
            <p role="alert" className="auth-alert mt-4 rounded-xl px-4 py-3 text-[0.9375rem]">
              {error}
            </p>
          )}
          <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => sheetRef.current?.close()} className={outline}>
              Go back
            </button>
            <button type="submit" disabled={!ready} aria-disabled={busy} className={primary}>
              {busy ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : <Check aria-hidden="true" className="size-4" strokeWidth={2.5} />}
              Record {value > 0 ? formatPeso(value) : "payment"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

/** Verify a payment a customer sent, for what really arrived, or reject it. */
export function ReviewPayment({ paymentId, amount, due, canVerify = true }: { paymentId: string; /** What the customer said they sent. */ amount: number; due: number; canVerify?: boolean }) {
  const { busy, result, run } = useAction(paymentId);
  const [rejecting, setRejecting] = useState(false);
  const fieldId = useId();
  const [received, setReceived] = useState(String(amount));
  const value = parseAmount(received);
  const over = value > due;
  return (
    <div>
      {canVerify && (
        <div className="mb-4">
          <label htmlFor={fieldId} className="text-[0.875rem] font-semibold text-ink">
            Amount that arrived
          </label>
          <div className="relative mt-1.5 max-w-[16rem]">
            <span aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[1rem] text-ink-2">
              ₱
            </span>
            <input
              id={fieldId}
              inputMode="decimal"
              autoComplete="off"
              value={received}
              onChange={(e) => setReceived(e.target.value.replace(/[^\d.,]/g, ""))}
              aria-invalid={over || undefined}
              aria-describedby={`${fieldId}-hint`}
              className="auth-input tabular pl-9 pr-4 text-[1.125rem]"
            />
          </div>
          <p id={`${fieldId}-hint`} aria-live="polite" className="mt-1.5 max-w-[48ch] text-[0.8125rem] text-ink-2">
            {over
              ? `That’s more than the ${formatPeso(due)} still due.`
              : value > 0 && value !== amount
                ? `The customer said they sent ${formatPeso(amount)}. They’ll be told ${formatPeso(value)} was received, and what’s still needed.`
                : "Change it if another amount reached the shop’s account."}
          </p>
        </div>
      )}
      <div className="flex flex-wrap gap-2.5">
        {canVerify && (
          <button type="button" disabled={value <= 0 || over} aria-disabled={!!busy} onClick={() => run("verify", () => verifyPayment(paymentId, value))} className={primary}>
            {busy === "verify" ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : <Check aria-hidden="true" className="size-4" strokeWidth={2.5} />}
            Verify {value > 0 ? formatPeso(value) : "payment"}
          </button>
        )}
        <button type="button" aria-disabled={!!busy} onClick={() => !busy && setRejecting(true)} className={outline}>
          Reject
        </button>
      </div>
      <Outcome result={result} />
      <ReasonDialog
        open={rejecting}
        title="Reject this payment?"
        body="The customer sees your reason and can send it again. If they have a time to pay, it starts running again with at least 24 hours left."
        label="What’s wrong with it?"
        placeholder="For example: the reference number isn’t in our account history."
        confirm="Reject payment"
        maxLength={300}
        onClose={() => setRejecting(false)}
        onConfirm={(reason) => run("reject", () => rejectPayment(paymentId, reason), { quiet: true })}
      />
    </div>
  );
}

/** Owner: record money given back on a cancelled order. */
export function RecordRefund({ orderId, left }: { orderId: string; left: number }) {
  const ids = { amount: useId(), note: useId() };
  const { run } = useAction(orderId);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState(String(left));
  const [method, setMethod] = useState<RefundMethod>("cash");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const { ref: sheetRef, props: sheetProps } = useSheet(open, busy, () => setOpen(false));
  const value = parseAmount(amount);
  const ready = value > 0 && value <= left && note.trim().length >= 3;

  const save = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    const r = await run("refund", () => recordRefund(orderId, value, method, note), { quiet: true });
    setBusy(false);
    if (r.ok || ("stale" in r && r.stale)) setOpen(false);
    else setError(r.message);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          // Start from what's left now, not what was left when the page first loaded.
          setAmount(String(left));
          setNote("");
          setError("");
          setOpen(true);
        }}
        className={outline}
      >
        Record a refund
      </button>
      <dialog ref={sheetRef} className="auth-dialog" aria-labelledby={`${ids.amount}-title`} {...sheetProps}>
        <form
          className="auth-sheet px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 sm:px-7 sm:pb-7"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <h2 id={`${ids.amount}-title`} className="voice-display text-[1.875rem]">
            Record a refund
          </h2>
          <p className="mt-2 text-[0.9375rem] text-ink-2">
            Money given back on this cancelled order. Up to <span className="tabular font-semibold text-ink">{formatPeso(left)}</span>, what’s left of what they paid.
          </p>
          <label htmlFor={ids.amount} className="mt-5 block text-[0.875rem] font-semibold text-ink">
            Amount given back
          </label>
          <div className="relative mt-1.5 max-w-[16rem]">
            <span aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[1rem] text-ink-2">
              ₱
            </span>
            <input
              id={ids.amount}
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ""))}
              aria-invalid={value > left || undefined}
              aria-describedby={`${ids.amount}-over`}
              className="auth-input tabular pl-9 pr-4 text-[1.125rem]"
            />
          </div>
          <p id={`${ids.amount}-over`} aria-live="polite" className="mt-1.5 text-[0.8125rem] font-semibold text-ink empty:hidden">
            {value > left ? `That’s more than the ${formatPeso(left)} left to give back.` : ""}
          </p>
          <p className="mt-5 text-[0.875rem] font-semibold text-ink">How it was given back</p>
          <div className="mt-1.5">
            <MethodSwitch method={method} onMethod={setMethod} options={REFUND_OPTIONS} label="How it was given back" />
          </div>
          <label htmlFor={ids.note} className="mt-5 block text-[0.875rem] font-semibold text-ink">
            Note
          </label>
          <input
            id={ids.note}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
            placeholder="For example: sent back to the customer’s GCash."
            aria-describedby={`${ids.note}-hint`}
            className="auth-input mt-1.5 px-4"
          />
          <p id={`${ids.note}-hint`} className="mt-1 text-[0.8125rem] text-ink-2">
            Required. The customer is told the amount; the note stays in the order’s history.
          </p>
          {error && (
            <p role="alert" className="auth-alert mt-4 rounded-xl px-4 py-3 text-[0.9375rem]">
              {error}
            </p>
          )}
          <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => sheetRef.current?.close()} className={outline}>
              Go back
            </button>
            <button type="submit" disabled={!ready} aria-disabled={busy} className={inkBtn}>
              {busy && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}
              Record refund
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

/** Owner: let an order start production, or be picked up, before it's paid enough. */
export function PaymentException({ orderId, kind }: { orderId: string; kind: "production" | "pickup" }) {
  const { busy, result, run } = useAction(orderId);
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        aria-disabled={!!busy}
        onClick={() => setOpen(true)}
        className="press rounded-full px-1 py-1 text-[0.875rem] font-semibold text-ink underline underline-offset-2 hover:decoration-2"
      >
        {kind === "production" ? "Owner: start without the down payment…" : "Owner: release without full payment…"}
      </button>
      <Outcome result={result} />
      <ReasonDialog
        open={open}
        title={kind === "production" ? "Start production before the down payment?" : "Release before it’s paid in full?"}
        body={
          kind === "production"
            ? "Production can start even though the down payment isn’t in yet. The history keeps your note; the payments still show what’s due."
            : "The order can be picked up with a balance still due. The history keeps your note; the payments still show what’s owed."
        }
        label="Why the exception?"
        placeholder={kind === "production" ? "For example: the school pays by voucher next week." : "For example: the coach will settle the balance on Friday."}
        confirm={kind === "production" ? "Allow production" : "Allow pickup"}
        maxLength={300}
        onClose={() => setOpen(false)}
        onConfirm={(reason) => run("override", () => overrideRule(orderId, kind, reason), { quiet: true })}
      />
    </div>
  );
}

/** Owner: check a counter e-payment against the shop's account, or undo a check. */
export function CheckCounterPayment({ paymentId, status }: { paymentId: string; status: "cashier_confirmed" | "matched" | "disputed" }) {
  const { busy, result, run } = useAction(paymentId);
  const [disputing, setDisputing] = useState(false);
  return (
    <div>
      {status === "cashier_confirmed" ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" aria-disabled={!!busy} onClick={() => run("match", () => checkCounterPayment(paymentId, "matched"))} className={primary}>
            {busy === "match" ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : <Check aria-hidden="true" className="size-4" strokeWidth={2.5} />}
            Matched
          </button>
          <button type="button" aria-disabled={!!busy} onClick={() => !busy && setDisputing(true)} className={outline}>
            Disputed
          </button>
        </div>
      ) : (
        <button type="button" aria-disabled={!!busy} onClick={() => run("undo", () => checkCounterPayment(paymentId, "cashier_confirmed"))} className={outline}>
          {busy === "undo" && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}
          Undo
        </button>
      )}
      <Outcome result={result} />
      <ReasonDialog
        open={disputing}
        title="Dispute this payment?"
        body="It stays on the sale, marked disputed, with your reason. Void the sale separately if the money never came in."
        label="What’s wrong with it?"
        placeholder="For example: not in our account history for that day."
        confirm="Mark disputed"
        maxLength={300}
        onClose={() => setDisputing(false)}
        onConfirm={(reason) => run("dispute", () => checkCounterPayment(paymentId, "disputed", reason), { quiet: true })}
      />
    </div>
  );
}

/**
 * What the reader saw on the customer's screenshot, beside what they typed. Read once when the
 * page opens (and kept); staff still decide by the shop's own account.
 */
export function PaymentReading({
  paymentId,
  amount,
  reference,
  provider,
  providers,
}: {
  paymentId: string;
  amount: number;
  reference: string | null;
  provider: string | null;
  providers: { code: string; name: string }[];
}) {
  const [state, setState] = useState<{ busy: boolean; result: ScreenshotReading | null }>({ busy: true, result: null });
  const started = useRef(false);
  const read = async (again: boolean) => {
    setState({ busy: true, result: null });
    try {
      setState({ busy: false, result: await readPaymentScreenshot(paymentId, again) });
    } catch {
      setState({ busy: false, result: { ok: false, kind: "unavailable", message: "We couldn’t reach the server." } });
    }
  };
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    read(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const r = state.result;
  if (r && !r.ok && r.kind === "none") return null;
  const name = (code: string | null) => providers.find((p) => p.code === code)?.name ?? null;
  const row = (label: string, value: React.ReactNode, mark?: "same" | "differs" | "check" | null) => (
    <>
      <dt className="text-ink-2">{label}</dt>
      <dd className="min-w-0 break-words text-ink">{value}</dd>
      <dd className="text-right text-[0.8125rem]">
        {mark === "same" && (
          <span className="inline-flex items-center gap-1 text-ink-2">
            <Check aria-hidden="true" className="size-3.5 text-accent" strokeWidth={2.5} />
            Matches
          </span>
        )}
        {(mark === "differs" || mark === "check") && (
          <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
            <span aria-hidden="true" className="size-2 rounded-full signal-dot" />
            {mark === "differs" ? "Differs" : "Check this"}
          </span>
        )}
      </dd>
    </>
  );

  return (
    <section aria-live="polite" className="mt-5 max-w-[36rem] rounded-2xl bg-ground-2 px-4 py-3.5 shadow-[inset_0_0_0_1px_var(--line)]">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[0.9375rem] font-semibold text-ink">What the reader saw</p>
        {!state.busy && (
          <button type="button" onClick={() => read(true)} className="press h-8 rounded-full px-2.5 text-[0.8125rem] font-semibold text-ink-2 hover:text-ink">
            Read again
          </button>
        )}
      </div>
      {state.busy ? (
        <p className="mt-2 inline-flex items-center gap-2 text-[0.875rem] text-ink-2">
          <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
          Reading the screenshot…
        </p>
      ) : r && !r.ok ? (
        <p className="mt-2 text-[0.875rem] text-ink-2">{r.message} Check the screenshot by eye.</p>
      ) : r && r.ok ? (
        <>
          <dl className="mt-2 grid grid-cols-[auto_1fr_auto] items-baseline gap-x-4 gap-y-1.5 text-[0.9375rem]">
            {row(
              "Amount",
              r.fields.amount !== null ? <span className="tabular">{formatPeso(r.fields.amount)}</span> : "Not on it",
              r.fields.amount === null ? null : Math.round(r.fields.amount * 100) === Math.round(amount * 100) ? "same" : "differs",
            )}
            {row(
              "Reference",
              r.fields.reference ? <span className="tabular">{formatReference(r.fields.provider ?? provider, r.fields.reference)}</span> : "Not on it",
              !r.fields.reference || !reference ? null : cleanReference(r.fields.reference) === cleanReference(reference) ? "same" : "differs",
            )}
            {row(
              "Provider",
              name(r.fields.provider) ?? "Couldn’t tell",
              r.fields.provider && provider ? (r.fields.provider === provider ? "same" : "differs") : null,
            )}
            {row("Status", r.fields.status ? { successful: "Successful", pending: "Pending", failed: "Failed", unknown: "Not shown" }[r.fields.status] : "—", r.fields.status && r.fields.status !== "successful" ? "check" : null)}
            {r.fields.date && row("Date", <span className="tabular">{r.fields.date}</span>)}
            {r.fields.recipient && row("Sent to", r.fields.recipient)}
          </dl>
          {r.concerns.length > 0 && (
            <ul className="mt-2.5 flex flex-wrap gap-1.5">
              {r.concerns.map((c) => (
                <li key={c} className={`rounded-[0.875rem] px-2.5 py-0.5 text-[0.8125rem] font-semibold leading-snug ${c === "suspicious" ? "bg-ink text-ground" : "text-ink shadow-[inset_0_0_0_1px_var(--ink)]"}`}>
                  {c === "suspicious" ? "May be edited" : c === "photo_quality" ? "Blurry or glared" : "More than one receipt"}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2.5 text-[0.8125rem] text-ink-2">The reader can be wrong. The shop’s own account decides.</p>
        </>
      ) : null}
    </section>
  );
}

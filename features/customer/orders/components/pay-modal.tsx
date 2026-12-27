"use client";

import { uuid } from "@/lib/uuid";
import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, ImagePlus, LoaderCircle, X } from "lucide-react";
import { prepareForUpload } from "@/features/shared/photos/prepare-upload";
import { formatPeso } from "@/features/shared/catalog/catalog";
import { cleanReference, digitsOnly, formatReference, referenceFits, referenceLength, type PaymentProvider } from "@/features/shared/payments/model";
import { payChoices, type Money } from "@/features/customer/orders/model";
import { createClient } from "@/lib/supabase/client";
import { submitPayment } from "@/features/customer/orders/actions";
import { SHOP } from "@/lib/shop";

const label = "text-[0.9375rem] font-semibold text-ink";
const errorText = "mt-2 text-[0.875rem] font-semibold text-ink";

/**
 * Pay online, in a modal (bottom sheet on phones): which e-wallet or bank (the ones the shop
 * takes online), the shop's account and QR code there, half or the full amount, the reference in that provider's form, and a screenshot of the receipt.
 * The draft stays while the modal is closed, and it can't close mid-upload or mid-send.
 */
export function PayModal({
  orderId,
  orderNumber,
  uid,
  money,
  providers,
  trigger,
  timed,
}: {
  orderId: string;
  orderNumber: string;
  uid: string;
  money: Money;
  /** The providers the shop takes online, in the shop's order. */
  providers: PaymentProvider[];
  trigger: string;
  /** The order has a time to pay, which waits while a receipt is being checked. */
  timed: boolean;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const ids = { title: useId(), amount: useId(), ref: useId(), proof: useId() };
  const choices = payChoices(money);
  const [picked, setPicked] = useState(0);
  const [code, setCode] = useState(providers[0]?.code ?? "");
  const [reference, setReference] = useState("");
  const [proof, setProof] = useState<{ path: string; url: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<"amount" | "reference" | "proof" | "form", string>>>({});
  const [sent, setSent] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const busy = uploading || sending;

  const value = (choices[picked] ?? choices[0]).value;
  const fields = useRef<Partial<Record<"amount" | "reference" | "proof", HTMLElement | null>>>({});
  /** After a failed send, take the customer to the first field with a problem (the sheet may have scrolled past it). */
  const focusFirst = (found: Partial<Record<string, string | undefined>>) => {
    const first = (["amount", "reference", "proof"] as const).find((k) => found[k]);
    if (!first) return;
    requestAnimationFrame(() => {
      const el = fields.current[first];
      el?.scrollIntoView({ block: "center" });
      el?.focus();
    });
  };
  const provider = providers.find((p) => p.code === code) ?? providers[0] ?? null;
  const length = provider ? referenceLength(provider) : null;
  const numeric = provider ? digitsOnly(provider) : true;
  const typed = cleanReference(reference).length;

  const open = () => {
    setErrors({});
    if (sent !== null) {
      // A fresh payment after one was sent.
      setSent(null);
      setReference("");
      setProof(null);
      setPicked(0);
    }
    dialog.current?.showModal();
  };
  const close = () => {
    if (!busy) dialog.current?.close();
  };

  const pickProof = async (file: File | undefined) => {
    if (!file) return;
    setErrors((e) => ({ ...e, proof: undefined }));
    setUploading(true);
    try {
      const { blob, ext, type } = await prepareForUpload(file);
      const path = `${uid}/${orderId}/${uuid()}.${ext}`;
      const { error } = await createClient().storage.from("payment-proofs").upload(path, blob, { contentType: type });
      if (error) throw new Error("The screenshot didn’t upload. Check your connection and try again.");
      setProof({ path, url: URL.createObjectURL(blob) });
    } catch (e) {
      setErrors((x) => ({ ...x, proof: e instanceof Error ? e.message : "The screenshot didn’t upload. Try again." }));
    } finally {
      setUploading(false);
    }
  };

  const send = async () => {
    const found: typeof errors = {};
    if (!provider) found.form = "Online payment isn’t available for this order right now. Pay at the counter.";
    else if (!referenceFits(provider, reference))
      found.reference = length ? `Enter the ${length}-digit reference number from your ${provider.name} receipt.` : `Enter the reference number from your ${provider.name} receipt.`;
    if (!proof) found.proof = "Add a screenshot of your receipt, so the shop can match it.";
    setErrors(found);
    if (Object.keys(found).length) return focusFirst(found);

    setSending(true);
    const result = await submitPayment(orderId, value, provider!.code, cleanReference(reference), proof!.path);
    setSending(false);
    if (!result.ok) {
      const found = { [result.field ?? "form"]: result.message };
      setErrors(found);
      focusFirst(found);
      return;
    }
    setSent(value);
    router.refresh();
  };

  const copyNumber = async () => {
    if (!provider?.accountNumber) return;
    try {
      await navigator.clipboard.writeText(provider.accountNumber.replace(/\s/g, ""));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard can be blocked; the number is on screen to copy by hand.
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={open}
        className="press inline-flex h-12 shrink-0 items-center justify-center rounded-full bg-action px-6 text-[0.9375rem] font-semibold text-action-ink hover:bg-action-deep"
      >
        {trigger}
      </button>

      <dialog
        ref={dialog}
        className="auth-dialog"
        aria-labelledby={ids.title}
        onCancel={(e) => busy && e.preventDefault()}
        onClick={(e) => e.target === e.currentTarget && close()}
      >
        <div className="auth-sheet px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 sm:px-7 sm:pb-7">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id={ids.title} className="voice-display text-[1.875rem]">
                {sent !== null ? "Payment sent" : providers.length === 1 && provider ? `Pay with ${provider.name}` : "Pay online"}
              </h2>
              <p className="tabular mt-1 text-[0.875rem] text-ink-2">{orderNumber}</p>
            </div>
            <button type="button" onClick={close} disabled={busy} className="press -mr-2 -mt-1 grid size-10 place-items-center rounded-full text-ink-2 hover:bg-ground-2 hover:text-ink disabled:opacity-50">
              <X aria-hidden="true" className="size-5" />
              <span className="sr-only">Close</span>
            </button>
          </div>

          {sent !== null ? (
            <div className="mt-5">
              <p className="text-[1rem] leading-relaxed text-ink">
                The shop will check your <span className="tabular font-semibold">{formatPeso(sent)}</span> {provider?.name ?? ""} payment against its
                account. {timed && "Your time to pay is paused until then. "}You’ll get a notification with the answer.
              </p>
              <button
                type="button"
                onClick={close}
                data-autofocus
                className="press mt-6 inline-flex h-12 w-full items-center justify-center rounded-xl bg-ink px-5 text-[1rem] font-semibold text-ground hover:opacity-90"
              >
                Done
              </button>
            </div>
          ) : (
            <>
              {/* 1. Which provider, and where to send it */}
              {providers.length > 1 && (
                <div className="mt-5">
                  <p className={label}>Pay with</p>
                  <div role="group" aria-label="Pay with" className="mt-2 flex flex-wrap gap-2">
                    {providers.map((p) => (
                      <button
                        key={p.code}
                        type="button"
                        aria-pressed={p.code === provider?.code}
                        onClick={() => {
                          if (p.code !== code) setReference("");
                          setCode(p.code);
                          setErrors((e) => ({ ...e, reference: undefined }));
                        }}
                        className="shop-chip press h-10 text-[0.9375rem]"
                      >
                        {p.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {provider && (
                <div className="mt-4 flex flex-col items-center gap-4 rounded-2xl bg-ground-2 p-4 text-center shadow-[inset_0_0_0_1px_var(--line)] sm:flex-row sm:text-left">
                  {provider.qrUrl && (
                    <a href={provider.qrUrl} target="_blank" rel="noreferrer" className="press flex shrink-0 flex-col items-center gap-1.5 rounded-xl">
                      {/* Big enough to scan from another screen; opens full size to save on a phone. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={provider.qrUrl} alt={`The shop’s ${provider.name} QR code`} className="size-44 rounded-xl bg-white object-contain p-1.5" />
                      <span className="text-[0.8125rem] font-semibold text-ink underline underline-offset-4">
                        Open to save<span className="sr-only"> the QR code</span>
                      </span>
                    </a>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[0.8125rem] text-ink-2">Send to {SHOP.name}’s {provider.name}</p>
                    <p className={`mt-0.5 text-[1rem] font-semibold ${provider.accountName ? "text-ink" : "text-ink-2"}`}>{provider.accountName ?? "Account name to follow"}</p>
                    <div className="mt-0.5 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                      <p className={`tabular text-[1.125rem] font-semibold ${provider.accountNumber ? "text-ink" : "text-ink-2"}`}>
                        {provider.accountNumber ?? "Number to follow"}
                      </p>
                      {provider.accountNumber && (
                        <button type="button" onClick={copyNumber} className="press inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[0.8125rem] font-semibold text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-ground">
                          {copied ? <Check aria-hidden="true" className="size-3.5" /> : <Copy aria-hidden="true" className="size-3.5" />}
                          {copied ? "Copied" : "Copy"}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
              {provider && (!provider.accountName || !provider.accountNumber) && (
                <p className="mt-2 text-[0.8125rem] text-ink-2">The shop’s {provider.name} details go here once they’re confirmed.</p>
              )}

              {/* 2. Half or everything */}
              <fieldset className="mt-6">
                <legend className={label}>How much</legend>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {choices.map((c, i) => (
                    <label
                      key={c.label}
                      className="press flex min-h-14 cursor-pointer items-center justify-between gap-3 rounded-xl px-4 py-2.5 shadow-[inset_0_0_0_1px_var(--line)] has-checked:shadow-[inset_0_0_0_2px_var(--ink)] has-focus-visible:shadow-[0_0_0_2px_var(--focus)]"
                    >
                      <span className="flex items-center gap-2.5 text-[0.9375rem] text-ink">
                        <input
                          ref={(el) => {
                            if (i === 0) fields.current.amount = el;
                          }}
                          type="radio"
                          name={ids.amount}
                          checked={value === c.value}
                          onChange={() => {
                            setPicked(i);
                            setErrors((e) => ({ ...e, amount: undefined }));
                          }}
                          className="size-4 accent-[var(--ink)]"
                        />
                        {c.label}
                      </span>
                      <span className="tabular text-[1rem] font-semibold text-ink">{formatPeso(c.value)}</span>
                    </label>
                  ))}
                </div>
                <p className={errors.amount ? errorText : "mt-2 text-[0.8125rem] leading-relaxed text-ink-2"}>
                  {errors.amount ?? `Send exactly this amount, then add the receipt below.${choices.length > 1 ? " If you pay half, the rest is paid at pickup." : ""}`}
                </p>
              </fieldset>

              {/* 3. Proof */}
              <div className="mt-6">
                <label htmlFor={ids.ref} className={label}>
                  {provider?.name ?? "E-payment"} reference number
                </label>
                <input
                  id={ids.ref}
                  ref={(el) => {
                    fields.current.reference = el;
                  }}
                  inputMode={numeric ? "numeric" : "text"}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  value={numeric ? formatReference(provider?.code ?? null, reference) : reference}
                  onChange={(e) => {
                    setReference(
                      numeric ? e.target.value.replace(/\D/g, "").slice(0, length ?? 40) : e.target.value.toUpperCase().replace(/[^A-Z0-9 -]/g, "").slice(0, 60),
                    );
                    setErrors((x) => ({ ...x, reference: undefined }));
                  }}
                  placeholder={numeric && length === 13 ? "0000 000 000000" : undefined}
                  aria-invalid={Boolean(errors.reference)}
                  aria-describedby={`${ids.ref}-hint`}
                  className={`auth-input tabular mt-2 px-4 tracking-[0.04em] ${errors.reference ? "is-error" : ""}`}
                />
                <p id={`${ids.ref}-hint`} className={errors.reference ? errorText : "mt-1.5 flex justify-between text-[0.8125rem] text-ink-2"}>
                  {errors.reference ?? (
                    <>
                      <span>{provider?.hint ?? "On your receipt."}</span>
                      {length && <span className="tabular">{typed}/{length}</span>}
                    </>
                  )}
                </p>
              </div>

              <div className="mt-6">
                <p id={ids.proof} className={label}>
                  Screenshot of the receipt
                </p>
                {proof ? (
                  <div className="mt-2 flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={proof.url} alt="Your receipt" className="h-24 w-auto max-w-[8rem] rounded-xl bg-[var(--photo-bg)] object-contain p-1 shadow-[inset_0_0_0_1px_var(--line)]" />
                    <button
                      type="button"
                      onClick={() => {
                        createClient().storage.from("payment-proofs").remove([proof.path]);
                        setProof(null);
                      }}
                      className="press inline-flex h-10 items-center rounded-full px-4 text-[0.875rem] font-semibold text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-ground-2"
                    >
                      Change
                    </button>
                  </div>
                ) : (
                  <label
                    className={`press mt-2 flex h-14 cursor-pointer items-center justify-center gap-2 rounded-xl text-[0.9375rem] font-semibold focus-within:shadow-[0_0_0_2px_var(--focus)] ${
                      errors.proof ? "text-ink shadow-[inset_0_0_0_2px_var(--ink)]" : "text-ink-2 shadow-[inset_0_0_0_1.5px_var(--line)] hover:text-ink"
                    }`}
                  >
                    {uploading ? <LoaderCircle aria-hidden="true" className="size-5 animate-spin" /> : <ImagePlus aria-hidden="true" className="size-5" />}
                    {uploading ? "Uploading…" : "Add screenshot"}
                    <input
                      ref={(el) => {
                        fields.current.proof = el;
                      }}
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      aria-labelledby={ids.proof}
                      aria-describedby={errors.proof ? `${ids.proof}-err` : undefined}
                      aria-invalid={Boolean(errors.proof)}
                      disabled={uploading}
                      onChange={(e) => {
                        pickProof(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                )}
                {errors.proof && (
                  <p id={`${ids.proof}-err`} className={errorText}>
                    {errors.proof}
                  </p>
                )}
              </div>

              {errors.form && (
                <p role="alert" className="auth-alert mt-5 rounded-xl px-4 py-3 text-[0.9375rem]">
                  {errors.form}
                </p>
              )}

              <button
                type="button"
                onClick={send}
                disabled={busy}
                className="press mt-7 inline-flex h-14 w-full items-center justify-center gap-2 rounded-full bg-action px-6 text-[1rem] font-semibold text-action-ink hover:bg-action-deep disabled:opacity-70"
              >
                {sending && <LoaderCircle aria-hidden="true" className="size-[1.125rem] animate-spin" />}
                {sending ? "Sending…" : `Send receipt for ${formatPeso(value)}`}
              </button>
              <p className="mt-3 text-center text-[0.8125rem] text-ink-2">Paying cash instead? Pay at the shop; staff record it there.</p>
            </>
          )}
        </div>
      </dialog>
    </>
  );
}

"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, LoaderCircle } from "lucide-react";
import { focusFirstError } from "@/features/shared/ui/focus-first-error";
import { CodeField, ResendCode } from "@/features/shared/auth/components/auth-code";
import { CODE_MINUTES, CODE_PATTERN, describeCodeError } from "@/features/shared/auth/credentials";
import { checkEmailChange, type EmailDraft, type EmailErrors, type EmailResult } from "@/features/shared/auth/validation";
import { createClient } from "@/lib/supabase/client";

const label = "text-[0.9375rem] font-semibold text-ink";
const hint = "mt-1.5 text-[0.8125rem] leading-relaxed text-ink-2";
const errorText = "mt-2 text-[0.875rem] font-semibold text-ink";

const NO_ANSWER = "We couldn’t reach the shop’s server. Check your connection and try again.";
const blank: EmailDraft = { email: "", password: "" };

/**
 * The account's email, and changing it: password first, then the code sent to the new one. `start`
 * is the side's own action, and the three lines say what the email is for there.
 */
export function AuthEmail({
  email,
  verified,
  start,
  text,
}: {
  email: string | null;
  verified: boolean;
  start: (draft: EmailDraft) => Promise<EmailResult>;
  text: { verified: string; missing: string; changed: string };
}) {
  const router = useRouter();
  const ids = { email: useId(), password: useId() };
  const form = useRef<HTMLFormElement>(null);
  const [step, setStep] = useState<"closed" | "form" | "code">("closed");
  const [draft, setDraft] = useState<EmailDraft>(blank);
  const [code, setCode] = useState("");
  const [sentAt, setSentAt] = useState(0);
  const [errors, setErrors] = useState<EmailErrors>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const fail = (found: EmailErrors) => {
    setErrors(found);
    focusFirstError(form.current);
  };

  const patch = (p: Partial<EmailDraft>) => {
    setDraft((d) => ({ ...d, ...p }));
    setErrors({});
  };

  const close = () => {
    setStep("closed");
    setDraft(blank);
    setCode("");
    setErrors({});
  };

  const send = async () => {
    const found = checkEmailChange(draft, verified ? email : null);
    if (Object.keys(found).length) return fail(found);
    setBusy(true);
    try {
      const r = await start(draft);
      // The code step has no email or password field, so any message goes above the buttons.
      if (!r.ok) return fail(step === "code" ? { form: Object.values(r.errors)[0] } : r.errors);
      setErrors({});
      setCode("");
      setSentAt(Date.now());
      setStep("code");
    } catch {
      fail({ form: NO_ANSWER });
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    if (!CODE_PATTERN.test(code)) return fail({ code: "Enter the 6 digits from the email." });
    setBusy(true);
    try {
      const { error } = await createClient().auth.verifyOtp({ email: draft.email.trim().toLowerCase(), token: code, type: "email_change" });
      if (error) return fail({ code: describeCodeError(error).message });
      close();
      setDone(true);
      router.refresh();
    } catch {
      fail({ code: NO_ANSWER });
    } finally {
      setBusy(false);
    }
  };

  const input = (key: keyof EmailDraft) => ({
    id: ids[key],
    value: draft[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => patch({ [key]: e.target.value }),
    "aria-invalid": Boolean(errors[key]) || undefined,
    "aria-describedby": `${ids[key]}-msg`,
    className: `auth-input mt-2 px-4 ${errors[key] ? "is-error" : ""}`,
  });

  return (
    <section aria-labelledby="email-title">
      <h2 id="email-title" className="voice-display border-b border-line pb-3 text-[1.75rem]">
        Email
      </h2>
      {step === "closed" ? (
        <div className="mt-6">
          {email && <p className="text-[1rem] text-ink [overflow-wrap:anywhere]">{email}</p>}
          <p role="status" className={email ? hint : "text-[0.9375rem] text-ink-2"}>
            {done ? (
              <span className="inline-flex items-center gap-1.5 text-[0.9375rem] font-semibold text-ink">
                <Check aria-hidden="true" className="size-4" />
                {text.changed}
              </span>
            ) : verified ? (
              text.verified
            ) : (
              text.missing
            )}
          </p>
          <button
            type="button"
            onClick={() => {
              setStep("form");
              setDone(false);
              requestAnimationFrame(() => document.getElementById(ids.email)?.focus());
            }}
            className="press mt-4 inline-flex h-11 items-center rounded-full px-5 text-[0.9375rem] font-semibold text-ink shadow-[inset_0_0_0_1.5px_var(--ink)] hover:bg-ground-2"
          >
            {verified ? "Change email" : "Add email"}
          </button>
        </div>
      ) : (
        <form
          ref={form}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (step === "code") verify();
            else send();
          }}
          className="mt-6 flex flex-col gap-6"
        >
          {step === "form" ? (
            <>
              <div>
                <label htmlFor={ids.email} className={label}>
                  New email
                </label>
                <input {...input("email")} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} maxLength={254} />
                <p id={`${ids.email}-msg`} className={errors.email ? errorText : hint}>
                  {errors.email ?? "We’ll send a code there. Nothing changes until you enter it."}
                </p>
              </div>
              <div>
                <label htmlFor={ids.password} className={label}>
                  Your password
                </label>
                <input {...input("password")} type="password" autoComplete="current-password" />
                <p id={`${ids.password}-msg`} className={errors.password ? errorText : "sr-only"}>
                  {errors.password}
                </p>
              </div>
            </>
          ) : (
            <>
              <p className="text-[0.9375rem] leading-relaxed text-ink-2">
                We sent a 6-digit code to{" "}
                <strong className="font-semibold text-ink [overflow-wrap:anywhere]">{draft.email.trim().toLowerCase()}</strong>. It works for {CODE_MINUTES}{" "}
                minutes.
              </p>
              <CodeField value={code} error={errors.code} autoFocus onChange={setCode} />
              <ResendCode sentAt={sentAt} busy={busy} onResend={send} />
            </>
          )}
          {errors.form && (
            <p role="alert" className="auth-alert rounded-xl px-4 py-3 text-[0.9375rem]">
              {errors.form}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={busy}
              className="press inline-flex h-12 items-center justify-center gap-2 rounded-full bg-action px-6 text-[0.9375rem] font-semibold text-action-ink hover:bg-action-deep disabled:opacity-80"
            >
              {busy && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}
              {step === "code" ? (busy ? "Checking…" : "Verify email") : busy ? "Sending…" : "Send code"}
            </button>
            <button
              type="button"
              onClick={close}
              disabled={busy}
              className="press inline-flex h-12 items-center rounded-full px-5 text-[0.9375rem] font-semibold text-ink-2 hover:bg-ground-2 hover:text-ink"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

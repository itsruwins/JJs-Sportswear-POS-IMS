"use client";

import { useId, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { focusFirstError } from "@/features/customer/account/focus-first-error";
import { LogOutButton } from "@/features/customer/shell/components/log-out-button";
import type { AccountGate } from "@/features/customer/shell/session";
import { CodeField, ResendCode } from "@/features/shared/auth/components/auth-code";
import { CODE_LENGTH, CODE_MINUTES, CODE_PATTERN, checkEmail, describeCodeError, describeSendError } from "@/features/shared/auth/credentials";
import { TermsCheck } from "@/features/shared/terms/components/terms-check";
import { TERMS_VERSION } from "@/features/shared/terms/model";
import { Wordmark } from "@/features/shared/ui/wordmark";
import { createClient } from "@/lib/supabase/client";
import { SHOP } from "@/lib/shop";

type Step = "email" | "code" | "terms";
type Errors = Partial<Record<"email" | "code" | "terms" | "form", string>>;

const NO_ANSWER = "We couldn’t reach the shop’s server. Check your connection and try again.";

/**
 * Stands in for every customer page until the account has a verified email and has agreed to the
 * Terms. New customers arrive with their code already sent; people from before this existed add
 * an email first.
 */
export function AccountVerify({ username, email: known, gate }: { username: string; email: string | null; gate: AccountGate }) {
  const router = useRouter();
  const emailId = useId();
  const form = useRef<HTMLFormElement>(null);
  const [step, setStep] = useState<Step>(!gate.needsEmail ? "terms" : gate.pendingEmail ? "code" : "email");
  const [email, setEmail] = useState(gate.pendingEmail ?? known ?? "");
  const [code, setCode] = useState("");
  const [agreed, setAgreed] = useState(!gate.needsTerms);
  const [sentAt, setSentAt] = useState(gate.codeSentAt ? Date.parse(gate.codeSentAt) : 0);
  const [errors, setErrors] = useState<Errors>({});
  const [working, setBusy] = useState(false);
  // Until the layout answers with the page (or the next step) in place of this one.
  const [opening, startOpening] = useTransition();
  const busy = working || opening;
  const open = () => {
    setBusy(false);
    startOpening(() => router.refresh());
  };

  const fail = (found: Errors) => {
    setBusy(false);
    setErrors(found);
    focusFirstError(form.current);
  };

  const agree = async () => {
    if (!gate.needsTerms) return true;
    const { error } = await createClient().rpc("agree_to_terms", { p_version: TERMS_VERSION });
    if (error) fail({ form: NO_ANSWER });
    return !error;
  };

  const sendCode = async () => {
    const to = email.trim().toLowerCase();
    const { error } = await createClient().auth.updateUser({ email: to });
    if (error) {
      const f = describeSendError(error);
      // The code step has no email field, so its message goes above the button.
      return fail({ [f.field === "email" && step === "email" ? "email" : "form"]: f.message });
    }
    setEmail(to);
    setSentAt(Date.now());
    setCode("");
    setStep("code");
    setBusy(false);
  };

  const checkCode = async (typed: string) => {
    if (!CODE_PATTERN.test(typed)) return fail({ code: "Enter the 6 digits from the email." });
    setBusy(true);
    setErrors({});
    const { error } = await createClient().auth.verifyOtp({ email, token: typed, type: "email_change" });
    if (error) return fail({ code: describeCodeError(error).message });
    // The layout looks again, and shows the page they came for (or the Terms, if those are left).
    open();
  };

  const submit = async () => {
    if (busy) return;
    if (step === "code") return checkCode(code).catch(() => fail({ code: NO_ANSWER }));
    const badEmail = step === "email" ? checkEmail(email) : null;
    if (badEmail || !agreed) {
      return fail({ email: badEmail ?? undefined, terms: agreed ? undefined : "Agree to the Terms to use your account." });
    }
    setBusy(true);
    setErrors({});
    try {
      if (!(await agree())) return;
      if (step === "email") await sendCode();
      else open();
    } catch {
      fail({ form: NO_ANSWER });
    }
  };

  const resend = async () => {
    setBusy(true);
    setErrors({});
    await sendCode().catch(() => fail({ form: NO_ANSWER }));
  };

  const copy = {
    email: {
      title: "Verify your email",
      sub: "Your account now needs an email only you can open. It keeps your orders safe, resets your password, and gets you news about your orders.",
      button: "Send code",
      busy: "Sending…",
    },
    code: {
      title: "Check your email",
      sub: null,
      button: "Verify email",
      busy: "Checking…",
    },
    terms: {
      title: "One last thing",
      sub: "Read and agree to the shop’s Terms to use your account.",
      button: "Agree and continue",
      busy: "Saving…",
    },
  }[step];

  return (
    <>
      <header className="mx-auto flex h-16 w-full max-w-[80rem] items-center justify-between px-4 sm:px-6 lg:px-10">
        <Link href="/" className="press -ml-1 flex rounded-lg px-1 py-1" aria-label={`${SHOP.name} home`}>
          <Wordmark compact bar />
        </Link>
        <LogOutButton />
      </header>
      <main id="main" className="mx-auto w-full max-w-[30rem] flex-1 px-4 pb-20 pt-8 sm:px-6 sm:pt-14">
        <h1 className="voice-display text-[clamp(2.25rem,5vw,3rem)]">{copy.title}</h1>
        <p className="mt-3 text-[1.0625rem] leading-relaxed text-ink-2">
          {copy.sub ?? (
            <>
              We sent a 6-digit code to <strong className="font-semibold text-ink [overflow-wrap:anywhere]">{email}</strong>. It works for {CODE_MINUTES}{" "}
              minutes.
            </>
          )}
        </p>

        <form
          ref={form}
          noValidate
          aria-busy={busy}
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="mt-8 flex flex-col gap-6"
        >
          {step === "email" && (
            <div>
              <label htmlFor={emailId} className="mb-2 block text-[0.9375rem] font-semibold text-ink">
                Email
              </label>
              <input
                id={emailId}
                type="email"
                inputMode="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (errors.email) setErrors((x) => ({ ...x, email: undefined }));
                }}
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={254}
                aria-invalid={Boolean(errors.email) || undefined}
                aria-describedby={`${emailId}-msg`}
                className={`auth-input px-4 ${errors.email ? "is-invalid" : ""}`}
              />
              <p id={`${emailId}-msg`} className={`mt-2 text-[0.875rem] leading-snug ${errors.email ? "font-semibold text-ink" : "text-ink-2"}`}>
                {errors.email ?? `You can log in with this or with @${username}.`}
              </p>
            </div>
          )}

          {step === "code" && (
            <CodeField
              value={code}
              error={errors.code}
              autoFocus
              onChange={(next) => {
                setCode(next);
                if (errors.code) setErrors({});
                // Typed or filled in by the phone: no need to press the button too.
                if (next.length === CODE_LENGTH && next !== code && !busy) checkCode(next).catch(() => fail({ code: NO_ANSWER }));
              }}
            />
          )}

          {step !== "code" && gate.needsTerms && (
            <TermsCheck
              checked={agreed}
              error={errors.terms}
              onChange={(on) => {
                setAgreed(on);
                if (on) setErrors((x) => ({ ...x, terms: undefined }));
              }}
            />
          )}

          {errors.form && (
            <p role="alert" className="auth-alert rounded-xl px-4 py-3 text-[0.9375rem] leading-snug">
              {errors.form}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="press inline-flex h-12 items-center justify-center gap-2 rounded-full bg-action px-6 text-[1rem] font-semibold text-action-ink hover:bg-action-deep disabled:cursor-progress disabled:opacity-80"
          >
            {busy && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}
            {busy ? copy.busy : copy.button}
          </button>
        </form>

        {step === "code" && (
          <div className="mt-6">
            <ResendCode sentAt={sentAt} busy={busy} onResend={resend} />
            <button
              type="button"
              onClick={() => {
                setStep("email");
                setErrors({});
              }}
              disabled={busy}
              className="press -ml-3 inline-flex h-11 items-center rounded-full px-3 text-[0.9375rem] font-semibold text-ink hover:bg-ground-2"
            >
              Use a different email
            </button>
          </div>
        )}
      </main>
    </>
  );
}

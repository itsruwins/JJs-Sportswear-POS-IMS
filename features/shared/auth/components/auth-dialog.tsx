"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ChevronDown, Eye, EyeOff, LoaderCircle, X } from "lucide-react";
import { CUSTOMER_HOME } from "@/lib/paths";
import { SHOP } from "@/lib/shop";
import { createClient } from "@/lib/supabase/client";
import { logIn, resetPassword, sendResetCode } from "@/features/shared/auth/actions";
import {
  CODE_MINUTES,
  CODE_PATTERN,
  PASSWORD_MIN,
  USERNAME_HINT,
  USERNAME_PATTERN,
  checkEmail,
  describeLogInError,
  describeSignUpError,
  usernameToEmail,
  type AuthFailure,
} from "@/features/shared/auth/credentials";
import { CodeField, ResendCode } from "@/features/shared/auth/components/auth-code";
import { TermsCheck } from "@/features/shared/terms/components/terms-check";
import { TERMS_VERSION } from "@/features/shared/terms/model";
import { FlipText } from "@/features/shared/ui/flip-text";
import { NameFields } from "@/features/shared/names/components/name-fields";
import { blankName, formatName, nameToRow, type NameParts } from "@/features/shared/names/model";
import { checkName, type NameErrors } from "@/features/shared/names/validation";

export type AuthMode = "signup" | "login";

/** What someone was about to do when the sheet came up. */
export type AuthReason = "checkout" | "custom-order" | "studio" | "chat";

type AuthDialogProps = {
  open: boolean;
  mode: AuthMode;
  reason?: AuthReason;
  /** Owner and staff on their way to the admin: the password alone says who they are. */
  passwordOnly: boolean;
  nonce: number;
  username: string | null;
  isStaff: boolean;
  onSignedIn: (username: string, userId: string) => void;
  onSignOut: () => Promise<void>;
  onClose: () => void;
};

const PHONE_SHEET = "(max-width: 639px)";

// Apple's momentum projection: where a flick would come to rest.
function project(velocity: number, decelerationRate = 0.998) {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

function rubberband(overshoot: number, dimension: number, constant = 0.55) {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

export function AuthDialog({ open, mode, reason, passwordOnly, nonce, username, isStaff, onSignedIn, onSignOut, onClose }: AuthDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedOnBackdrop = useRef(false);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open, nonce]);

  // Phones: drag the sheet's header down to dismiss. Tracks 1:1, projects the flick,
  // and either springs back or leaves along the same path it arrived.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const phone = window.matchMedia(PHONE_SHEET);
    let pointerId = -1;
    let startY = 0;
    let dy = 0;
    let samples: { y: number; t: number }[] = [];

    const onDown = (e: PointerEvent) => {
      if (!phone.matches || e.button !== 0) return;
      const target = e.target as HTMLElement;
      if (!target.closest("[data-drag-handle]") || target.closest("button, a, input, label")) return;
      pointerId = e.pointerId;
      startY = e.clientY;
      dy = 0;
      samples = [{ y: e.clientY, t: e.timeStamp }];
      dialog.setPointerCapture(e.pointerId);
      dialog.style.transition = "none";
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      const raw = e.clientY - startY;
      dy = raw >= 0 ? raw : rubberband(raw, dialog.offsetHeight);
      dialog.style.transform = `translateY(${dy}px)`;
      samples.push({ y: e.clientY, t: e.timeStamp });
      if (samples.length > 5) samples.shift();
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      pointerId = -1;
      const first = samples[0];
      const last = samples[samples.length - 1];
      const velocity = ((last.y - first.y) / Math.max(1, last.t - first.t)) * 1000;
      const dismiss = e.type === "pointerup" && dy + project(velocity) > dialog.offsetHeight * 0.4;
      // Hand back to CSS: the transition starts from the sheet's current position.
      dialog.style.transition = "";
      dialog.style.transform = "";
      if (dismiss) dialog.close();
    };

    dialog.addEventListener("pointerdown", onDown);
    dialog.addEventListener("pointermove", onMove);
    dialog.addEventListener("pointerup", onUp);
    dialog.addEventListener("pointercancel", onUp);
    return () => {
      dialog.removeEventListener("pointerdown", onDown);
      dialog.removeEventListener("pointermove", onMove);
      dialog.removeEventListener("pointerup", onUp);
      dialog.removeEventListener("pointercancel", onUp);
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className="auth-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      onPointerDown={(e) => {
        pressedOnBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        // Close only on a click that both started and ended on the backdrop.
        if (e.target === e.currentTarget && pressedOnBackdrop.current) ref.current?.close();
      }}
    >
      <div className="auth-sheet overflow-x-hidden overflow-y-auto no-scrollbar">
        <AuthPanel
          key={nonce}
          initialMode={mode}
          reason={reason}
          passwordOnly={passwordOnly}
          titleId={titleId}
          signedInAs={username}
          isStaff={isStaff}
          onSignedIn={onSignedIn}
          onSignOut={onSignOut}
          onDone={() => ref.current?.close()}
        />
      </div>
    </dialog>
  );
}

type PanelProps = {
  initialMode: AuthMode;
  reason?: AuthReason;
  passwordOnly: boolean;
  titleId: string;
  signedInAs: string | null;
  isStaff: boolean;
  onSignedIn: (username: string, userId: string) => void;
  onSignOut: () => Promise<void>;
  onDone: () => void;
};

type Errors = NameErrors & Partial<Record<"username" | "password" | "email" | "code" | "terms" | "form", string>>;

const COPY = {
  signup: {
    title: "Claim your board.",
    sub: "Your custom orders, payments, and chats with the shop live here. We’ll email you a code to confirm it’s you.",
    submit: "Create account",
    pending: "Creating account…",
  },
  login: {
    title: "Back on the board.",
    sub: "Log in with your username or email.",
    submit: "Log in",
    pending: "Logging in…",
  },
} as const;

const STAFF_COPY = {
  title: "Open the admin.",
  sub: "Enter your owner or staff password. First time here? Use your username once.",
  submit: "Log in",
  pending: "Logging in…",
} as const;

/** Forgot password: ask for a code, then use it. */
const RESET_COPY = {
  forgot: {
    title: "Reset your password.",
    sub: "Enter your username or email. We’ll send a code to the email on your account.",
    submit: "Send code",
    pending: "Sending…",
  },
  reset: {
    title: "Check your email.",
    sub: `If that account has a verified email, a 6-digit code is on its way. It works for ${CODE_MINUTES} minutes.`,
    submit: "Save and log in",
    pending: "Saving…",
  },
} as const;

/** The sheet's heading when something needs an account: what it's for, and what happens next. */
const REASONS: Record<AuthReason, { title: Record<AuthMode, string>; sub: string }> = {
  checkout: {
    title: { login: "Log in to place your order.", signup: "Create an account to order." },
    sub: "Your cart comes with you. The account is how the shop knows whose order it is, and where you follow it.",
  },
  "custom-order": {
    title: { login: "Log in to start your order.", signup: "Create an account to order." },
    sub: "Your request, its price, and every update from the shop are kept in your account.",
  },
  studio: {
    title: { login: "Log in to start designing.", signup: "Create an account to design." },
    sub: "You get three designs a day, saved to your account so you can order one later.",
  },
  chat: {
    title: { login: "Log in to message the shop.", signup: "Create an account to ask." },
    sub: "The shop’s reply waits in your account, so you can read it whenever you’re back.",
  },
};

function AuthPanel({ initialMode, reason, passwordOnly, titleId, signedInAs, isStaff, onSignedIn, onSignOut, onDone }: PanelProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [onlyPassword, setOnlyPassword] = useState(passwordOnly);
  const [view, setView] = useState<"form" | "forgot" | "reset" | "done">(signedInAs ? "done" : "form");
  const [who, setWho] = useState(signedInAs ?? "");

  const [username, setUsername] = useState("");
  const [name, setName] = useState<NameParts>(blankName);
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showContact, setShowContact] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [pending, setPending] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [code, setCode] = useState("");
  const [sentAt, setSentAt] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);

  const ids = { username: useId(), password: useId(), phone: useId(), email: useId(), form: useId() };
  const signingUp = view === "form" && mode === "signup";
  const staffLogIn = view === "form" && mode === "login" && onlyPassword;
  const copy = view === "forgot" || view === "reset" ? RESET_COPY[view] : staffLogIn ? STAFF_COPY : { ...COPY[mode], ...(reason ? { title: REASONS[reason].title[mode], sub: REASONS[reason].sub } : null) };

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setView("form");
    setErrors({});
  };

  const focusFirstField = () => requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus());

  // The forgot-password steps keep the sheet open, so the next field takes the focus.
  const show = (next: "forgot" | "reset") => {
    setView(next);
    setErrors({});
    setCode("");
    setPassword("");
    focusFirstField();
  };

  const validate = (): Errors => {
    const next: Errors = {};
    if (signingUp) {
      if (!USERNAME_PATTERN.test(username)) next.username = `Use ${USERNAME_HINT.toLowerCase()}`;
      Object.assign(next, checkName(name));
      const badEmail = checkEmail(email);
      if (badEmail) next.email = badEmail;
      if (password.length < PASSWORD_MIN) next.password = `Use at least ${PASSWORD_MIN} characters.`;
      if (!agreed) next.terms = "Agree to the Terms to create an account.";
      return next;
    }
    if (view === "reset") {
      if (!CODE_PATTERN.test(code)) next.code = "Enter the 6 digits from the email.";
      if (password.length < PASSWORD_MIN) next.password = `Use at least ${PASSWORD_MIN} characters.`;
      return next;
    }
    // Logging in without one is how the owner and staff do it.
    if (view === "forgot" && !username) next.username = "Enter your username or email.";
    if (view === "form" && !password) next.password = "Enter your password.";
    return next;
  };

  const focusFirstError = () =>
    // The first flagged field in the form's order.
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus());

  const applyFailure = (failure: AuthFailure) => {
    // A customer who missed the first field needs to hear about that, not only the password.
    const missed = view === "form" && mode === "login" && !onlyPassword && !username && failure.field === "password";
    setErrors({ [failure.field]: failure.message, ...(missed ? { username: "Customers: enter your username or email." } : null) });
    focusFirstError();
  };

  const signUp = async () => {
    const supabase = createClient();
    const { data, error } = await supabase.auth.signUp({
      email: usernameToEmail(username),
      password,
      options: {
        data: {
          username,
          ...nameToRow(name),
          // For a database that hasn't had the name-parts update yet; ignored once it has.
          full_name: formatName(name),
          phone: phone.trim() || null,
          email: email.trim().toLowerCase(),
        },
      },
    });
    if (error) return applyFailure(describeSignUpError(error));
    if (!data.session) {
      return setErrors({
        form: "Your account was created, but it can’t sign in yet. Message the shop and they’ll activate it.",
      });
    }
    // The account exists now, so a problem with either of these can't stop here: the next page
    // asks for whatever is still missing (features/customer/account/components/account-verify.tsx).
    await supabase.rpc("agree_to_terms", { p_version: TERMS_VERSION });
    await supabase.auth.updateUser({ email: email.trim().toLowerCase() });
    return { username, userId: data.session.user.id };
  };

  const sendCode = async () => {
    setPending(true);
    try {
      const r = await sendResetCode(username);
      if (!r.ok) return applyFailure(r.failure);
      if (view !== "reset") show("reset");
      else {
        setErrors({});
        setCode("");
      }
      setSentAt(Date.now());
    } catch (err) {
      applyFailure(describeLogInError(err as { message?: string }));
    } finally {
      setPending(false);
    }
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length) return focusFirstError();
    if (view === "forgot") return sendCode();

    setPending(true);
    try {
      if (signingUp) {
        const made = await signUp();
        // The button keeps working until the page with the code step opens.
        if (made) onSignedIn(made.username, made.userId);
        else setPending(false);
        return;
      }
      const r = view === "reset" ? await resetPassword(username, code, password) : await logIn(username, password);
      setPending(false);
      if (!r.ok) return applyFailure(r.failure);
      setWho(r.username);
      onSignedIn(r.username, r.userId);
      setPassword("");
      setView("done");
    } catch (err) {
      setPending(false);
      applyFailure(describeLogInError(err as { message?: string }));
    }
  };

  if (view === "done") {
    return (
      <>
        <SheetHeader titleId={titleId} title="You’re on the board." sub={`Signed in as @${who}.`} onDone={onDone} />
        <div className="px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 sm:px-7 sm:pb-7">
          <WelcomeBoard />
          <p className="mt-5 text-[0.9375rem] leading-relaxed text-ink-2">
            {isStaff
              ? "Your staff tools are in the admin."
              : "Your custom orders, payments, and messages with the shop will all be under this account."}
          </p>
          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row-reverse">
            <a
              href={isStaff ? "/admin" : CUSTOMER_HOME}
              data-autofocus
              className="press inline-flex h-12 flex-1 items-center justify-center rounded-xl bg-action px-5 text-[1rem] font-semibold text-action-ink hover:bg-action-deep"
            >
              {isStaff ? "Open admin" : "Open the shop"}
            </a>
            <button
              type="button"
              onClick={async () => {
                await onSignOut();
                setWho("");
                setView("form");
                setMode("login");
              }}
              className="press inline-flex h-12 items-center justify-center rounded-xl px-5 text-[1rem] font-semibold text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-ground-2"
            >
              Log out
            </button>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <SheetHeader
        titleId={titleId}
        title={copy.title}
        sub={copy.sub}
        onDone={onDone}
        switcher={staffLogIn ? undefined : (
          <div role="group" aria-label="Account" className="board-well flex rounded-full p-1">
            {(["signup", "login"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => switchMode(m)}
                className={`press rounded-full px-3.5 py-1.5 text-[0.875rem] font-semibold whitespace-nowrap ${
                  mode === m ? "bg-card text-card-ink shadow-[0_1px_3px_oklch(0_0_0/0.3)]" : "text-board-ink-2 hover:text-board-ink"
                }`}
              >
                {m === "signup" ? "Create account" : "Log in"}
              </button>
            ))}
          </div>
        )}
      />

      <form
        ref={formRef}
        noValidate
        onSubmit={submit}
        aria-busy={pending}
        aria-describedby={errors.form ? ids.form : undefined}
        className="flex flex-col gap-5 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 sm:px-7 sm:pb-7"
      >
        {view !== "reset" && !staffLogIn && (
          <Field
            id={ids.username}
            label={signingUp ? "Username" : "Username or email"}
            error={errors.username}
            hint={signingUp ? USERNAME_HINT : view === "form" ? "Owner and staff: leave this blank." : undefined}
          >
            <div className={`auth-input flex items-center ${errors.username ? "is-invalid" : ""}`}>
              {signingUp && (
                <span aria-hidden="true" className="pl-4 text-ink-2">
                  @
                </span>
              )}
              <input
                id={ids.username}
                data-autofocus
                value={username}
                onChange={(e) => setUsername(e.target.value.trim())}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={signingUp ? 30 : 254}
                placeholder={signingUp ? "mayon.blazers" : undefined}
                aria-invalid={!!errors.username}
                aria-describedby={`${ids.username}-msg`}
                className={`h-full min-w-0 flex-1 bg-transparent pr-4 outline-none ${signingUp ? "pl-0.5" : "pl-4"}`}
              />
            </div>
          </Field>
        )}

        {view === "reset" && <CodeField value={code} error={errors.code} onChange={setCode} />}

        {signingUp && (
          <NameFields
            value={name}
            errors={errors}
            onChange={(patch) => {
              setName((n) => ({ ...n, ...patch }));
              const key = Object.keys(patch)[0] as keyof NameParts;
              if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
            }}
            examples
            errorDot
          />
        )}

        {signingUp && (
          <Field id={ids.email} label="Email" error={errors.email} hint="We send a code here to confirm it, then news about your orders.">
            <input
              id={ids.email}
              type="email"
              inputMode="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={254}
              aria-invalid={!!errors.email}
              aria-describedby={`${ids.email}-msg`}
              className={`auth-input px-4 ${errors.email ? "is-invalid" : ""}`}
            />
          </Field>
        )}

        {view !== "forgot" && (
          <Field
            id={ids.password}
            label={view === "reset" ? "New password" : "Password"}
            error={errors.password}
            hint={signingUp || view === "reset" ? `At least ${PASSWORD_MIN} characters.` : undefined}
          >
            <div className={`auth-input flex items-center ${errors.password ? "is-invalid" : ""}`}>
              <input
                id={ids.password}
                data-autofocus={staffLogIn || undefined}
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                // The counter's computer is shared, so its browser isn't asked to remember a staff password.
                autoComplete={staffLogIn ? "off" : signingUp || view === "reset" ? "new-password" : "current-password"}
                aria-invalid={!!errors.password}
                aria-describedby={`${ids.password}-msg`}
                className="h-full min-w-0 flex-1 bg-transparent pl-4 outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                className="press mr-1.5 grid size-9 place-items-center rounded-lg text-ink-2 hover:bg-line/50 hover:text-ink"
              >
                {showPassword ? <EyeOff className="size-[1.1rem]" aria-hidden="true" /> : <Eye className="size-[1.1rem]" aria-hidden="true" />}
              </button>
            </div>
          </Field>
        )}

        {signingUp && (
          <div>
            <button
              type="button"
              onClick={() => setShowContact((v) => !v)}
              aria-expanded={showContact}
              className="press inline-flex min-h-11 items-center gap-1.5 rounded-lg text-[0.9375rem] font-semibold text-ink"
            >
              Add a phone number
              <span className="font-normal text-ink-2">(optional)</span>
              <ChevronDown
                aria-hidden="true"
                className={`size-4 text-ink-2 transition-transform duration-200 ${showContact ? "rotate-180" : ""}`}
              />
            </button>
            {showContact && (
              <div className="mt-3">
                <Field id={ids.phone} label="Phone">
                  <input
                    id={ids.phone}
                    type="tel"
                    inputMode="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    autoComplete="tel"
                    maxLength={20}
                    placeholder="0917 123 4567"
                    aria-describedby={`${ids.phone}-msg`}
                    className="auth-input px-4"
                  />
                </Field>
              </div>
            )}
          </div>
        )}

        {signingUp && (
          <TermsCheck
            checked={agreed}
            error={errors.terms}
            onChange={(on) => {
              setAgreed(on);
              if (on) setErrors((e) => ({ ...e, terms: undefined }));
            }}
          />
        )}

        {errors.form && (
          <p id={ids.form} role="alert" className="auth-alert rounded-xl px-4 py-3 text-[0.9375rem] leading-snug">
            {errors.form}
          </p>
        )}

        <button
          type="submit"
          disabled={pending}
          className="press inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-action px-5 text-[1rem] font-semibold text-action-ink hover:bg-action-deep disabled:cursor-progress disabled:opacity-80"
        >
          {pending && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}
          {pending ? copy.pending : copy.submit}
        </button>

        {view === "reset" && <ResendCode sentAt={sentAt} busy={pending} onResend={sendCode} />}

        <div className="text-center text-[0.9375rem] text-ink-2">
          {view !== "form" ? (
            <>
              <button type="button" onClick={() => switchMode("login")} className="min-h-11 font-semibold text-ink underline">
                Back to log in
              </button>
              <p className="text-[0.875rem]">No verified email on your account? Call the shop at <span className="whitespace-nowrap">{SHOP.phone}</span>.</p>
            </>
          ) : mode === "signup" ? (
            <>
              Already have an account?{" "}
              <button type="button" onClick={() => switchMode("login")} className="font-semibold text-ink underline">
                Log in
              </button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => show("forgot")} className="min-h-11 font-semibold text-ink underline">
                Forgot password?
              </button>
              {staffLogIn ? (
                <p>
                  <button
                    type="button"
                    onClick={() => {
                      setOnlyPassword(false);
                      setErrors({});
                      focusFirstField();
                    }}
                    className="min-h-11 font-semibold text-ink underline"
                  >
                    Use your username instead
                  </button>
                </p>
              ) : (
                <p>
                  New here?{" "}
                  <button type="button" onClick={() => switchMode("signup")} className="min-h-11 font-semibold text-ink underline">
                    Create an account
                  </button>
                </p>
              )}
            </>
          )}
        </div>
      </form>
    </>
  );
}

function SheetHeader({
  titleId,
  title,
  sub,
  switcher,
  onDone,
}: {
  titleId: string;
  title: string;
  sub: string;
  switcher?: React.ReactNode;
  onDone: () => void;
}) {
  return (
    <header data-drag-handle className="auth-head relative px-5 pb-6 pt-2 text-board-ink sm:rounded-none sm:px-7 sm:pb-7 sm:pt-5">
      <span aria-hidden="true" className="mx-auto mb-3 block h-1.5 w-10 rounded-full bg-board-ink/35 sm:hidden" />
      <div className="flex min-h-10 items-center justify-between gap-3">
        {switcher ?? <span />}
        <button
          type="button"
          onClick={onDone}
          aria-label="Close"
          className="press grid size-10 shrink-0 place-items-center rounded-full text-board-ink-2 hover:bg-board-deep hover:text-board-ink"
        >
          <X aria-hidden="true" className="size-5" />
        </button>
      </div>
      <h2 id={titleId} className="voice-display mt-5 text-[2.25rem] sm:text-[2.5rem]">
        {title}
      </h2>
      <p className="mt-2 max-w-[40ch] text-[0.9375rem] leading-relaxed text-board-ink-2">{sub}</p>
    </header>
  );
}

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-[0.9375rem] font-semibold text-ink">
        {label}
      </label>
      {children}
      {(error || hint) && (
        <p
          id={`${id}-msg`}
          className={`mt-2 flex gap-2 text-[0.875rem] leading-snug ${error ? "font-semibold text-ink" : "text-ink-2"}`}
        >
          {error && <span aria-hidden="true" className="mt-[0.4em] size-1.5 shrink-0 rounded-full signal-dot" />}
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

/** The success state flips in on the same cards as the scoreboard. */
function WelcomeBoard() {
  const [word, setWord] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setWord("YOU'RE IN"), 120);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div className="board-well rounded-2xl px-2 py-4 text-center">
      <FlipText text={word} length={9} align="center" label="You're in" className="text-[min(9vw,2.6rem)]" />
    </div>
  );
}

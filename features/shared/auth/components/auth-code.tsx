"use client";

import { useEffect, useId, useState } from "react";
import { CODE_LENGTH, CODE_WAIT_SECONDS } from "@/features/shared/auth/credentials";

/** One field for the whole emailed code, so phones can fill it in and it can be pasted. */
export function CodeField({
  value,
  error,
  onChange,
  autoFocus = false,
}: {
  value: string;
  error?: string;
  onChange: (code: string) => void;
  autoFocus?: boolean;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-[0.9375rem] font-semibold text-ink">
        6-digit code
      </label>
      <input
        id={id}
        data-autofocus
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH))}
        inputMode="numeric"
        autoComplete="one-time-code"
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? `${id}-msg` : undefined}
        className={`auth-input tabular px-4 text-center !text-[1.5rem] font-semibold tracking-[0.35em] ${error ? "is-invalid" : ""}`}
      />
      {error && (
        <p id={`${id}-msg`} role="alert" className="mt-2 flex gap-2 text-[0.875rem] font-semibold leading-snug text-ink">
          <span aria-hidden="true" className="mt-[0.4em] size-1.5 shrink-0 rounded-full signal-dot" />
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * Sending another code, once the minute Supabase asks for has passed. `sentAt` is when the last one left, in milliseconds.
 */
export function ResendCode({ sentAt, busy, onResend }: { sentAt: number; busy: boolean; onResend: () => void }) {
  // Counted from the first render in the browser, so the server's page and this one agree.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = window.setTimeout(tick, 0);
    const every = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
    };
  }, [sentAt]);
  const left = now === null ? CODE_WAIT_SECONDS : Math.min(CODE_WAIT_SECONDS, Math.ceil(CODE_WAIT_SECONDS - (now - sentAt) / 1000));

  return (
    <div className="text-[0.9375rem] leading-relaxed text-ink-2">
      <p>No email yet? Check your spam folder, and that the address is right. Then send a new code.</p>
      <button
        type="button"
        onClick={onResend}
        disabled={busy || left > 0}
        className="press -ml-3 mt-1 inline-flex h-11 items-center rounded-full px-3 font-semibold text-ink hover:bg-ground-2 disabled:text-ink-2 disabled:hover:bg-transparent"
      >
        <span className="tabular">{left > 0 ? `Send a new code in ${left}s` : "Send a new code"}</span>
      </button>
    </div>
  );
}

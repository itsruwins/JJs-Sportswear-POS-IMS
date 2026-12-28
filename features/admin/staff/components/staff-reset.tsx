"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, LoaderCircle } from "lucide-react";
import { resetStaffPassword } from "@/features/admin/staff/actions";
import { displayName, type Account } from "@/features/admin/staff/data";

const plain =
  "press inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-[0.9375rem] font-semibold text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-ground-2 disabled:opacity-60";
const filled =
  "press inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-ink px-5 text-[0.9375rem] font-semibold text-ground hover:opacity-90 disabled:opacity-50";

/** Resetting a staff member's password: asks first, then shows the one-time code once. */
export function StaffReset({ account, onClose }: { account: Account | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  // The last account stays rendered while the sheet animates out; every opening starts over.
  const [shown, setShown] = useState<Account | null>(account);
  const [wasOpen, setWasOpen] = useState(Boolean(account));
  const [opened, setOpened] = useState(0);
  if (Boolean(account) !== wasOpen) {
    setWasOpen(Boolean(account));
    if (account) {
      setShown(account);
      setOpened((n) => n + 1);
    }
  }

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (account && !dialog.open) dialog.showModal();
    else if (!account && dialog.open) dialog.close();
  }, [account]);

  return (
    <dialog
      ref={ref}
      className="auth-dialog"
      aria-labelledby="reset-title"
      onCancel={(e) => busy && e.preventDefault()}
      onClose={() => {
        // The code can't be shown again, so the sheet waits for it.
        if (busy) ref.current?.showModal();
        else onClose();
      }}
    >
      {shown && <ResetForm key={opened} account={shown} busy={busy} setBusy={setBusy} onClose={() => ref.current?.close()} />}
    </dialog>
  );
}

function ResetForm({ account, busy, setBusy, onClose }: { account: Account; busy: boolean; setBusy: (b: boolean) => void; onClose: () => void }) {
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  const who = displayName(account);

  const reset = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const r = await resetStaffPassword(account.id);
      if (r.ok) {
        setCode(r.code);
        requestAnimationFrame(() => title.current?.focus());
      } else setError(r.message);
    } catch {
      setError("We couldn’t reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      setError("Your browser didn’t allow copying. Write the code down instead.");
    }
  };

  return (
    <div className="auth-sheet px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 sm:px-7 sm:pb-7">
      <h2 id="reset-title" ref={title} tabIndex={-1} className="voice-display text-[1.875rem] outline-none">
        {code ? `Give this code to ${who}` : `Reset ${who}’s password?`}
      </h2>
      <p className="mt-3 text-[0.9375rem] leading-relaxed text-ink-2">
        {code
          ? "They type it as their password, then choose their own. It works for 24 hours. You won’t see it again after you close this."
          : "Their password stops working and they have to log in again. You get a one-time code to give them."}
      </p>

      {code && <p className="voice-board mt-5 select-all rounded-2xl bg-ground-2 px-4 py-5 text-center text-[1.75rem] text-ink">{code}</p>}

      {error && (
        <p role="alert" className="auth-alert mt-4 rounded-xl px-4 py-3 text-[0.9375rem]">
          {error}
        </p>
      )}

      <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
        {code ? (
          <>
            <button type="button" onClick={copy} className={plain}>
              {copied ? <Check aria-hidden="true" className="size-4" /> : <Copy aria-hidden="true" className="size-4" />}
              <span aria-live="polite">{copied ? "Copied" : "Copy code"}</span>
            </button>
            <button type="button" onClick={onClose} className={filled}>
              Done
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={onClose} disabled={busy} autoFocus className={plain}>
              Cancel
            </button>
            <button type="button" onClick={reset} disabled={busy} className={filled}>
              {busy && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}
              {busy ? "Resetting…" : "Reset password"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

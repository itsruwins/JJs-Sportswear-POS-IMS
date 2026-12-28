"use client";

import { useId, useRef, useState } from "react";
import { Eye, EyeOff, LoaderCircle } from "lucide-react";
import type { PasswordResult } from "@/features/admin/account/actions";
import { checkPasswordDraft, type PasswordDraft, type PasswordErrors } from "@/features/admin/account/validation";
import { STAFF_PASSWORD_MIN } from "@/features/shared/auth/credentials";
import { focusFirstError } from "@/features/shared/ui/focus-first-error";

const blank: PasswordDraft = { current: "", next: "", confirm: "" };

/** Choosing a password: the first one (`first`, with no current password to ask for) or a change. */
export function AccountPassword({
  username,
  first = false,
  save,
  onSaved,
  busyAfter = false,
  submit: submitText,
  onCancel,
}: {
  username: string;
  first?: boolean;
  save: (d: PasswordDraft) => Promise<PasswordResult>;
  onSaved: () => void;
  /** Keeps the button working while the next page opens. */
  busyAfter?: boolean;
  submit: string;
  onCancel?: () => void;
}) {
  const ids = { current: useId(), next: useId(), confirm: useId() };
  const form = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState<PasswordDraft>(blank);
  const [errors, setErrors] = useState<PasswordErrors>({});
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const busy = saving || busyAfter;

  const fail = (found: PasswordErrors) => {
    setErrors(found);
    focusFirstError(form.current);
  };

  const submit = async () => {
    if (busy) return;
    const found = checkPasswordDraft(draft, username, first);
    if (Object.keys(found).length) return fail(found);
    setSaving(true);
    setErrors({});
    try {
      const r = await save(draft);
      if (!r.ok) return fail(r.errors);
      onSaved();
    } catch {
      fail({ form: "We couldn’t reach the server. Check your connection and try again." });
    } finally {
      setSaving(false);
    }
  };

  const field = (key: keyof PasswordDraft, label: string, hint?: string) => (
    <div>
      <label htmlFor={ids[key]} className="text-[0.9375rem] font-semibold text-ink">
        {label}
      </label>
      <input
        id={ids[key]}
        type={show ? "text" : "password"}
        value={draft[key]}
        onChange={(e) => {
          setDraft((d) => ({ ...d, [key]: e.target.value }));
          if (errors[key] || errors.form) setErrors((x) => ({ ...x, [key]: undefined, form: undefined }));
        }}
        autoFocus={key === (first ? "next" : "current")}
        autoComplete={key === "current" ? "current-password" : "new-password"}
        aria-invalid={Boolean(errors[key]) || undefined}
        aria-describedby={`${ids[key]}-msg`}
        className={`auth-input mt-2 px-4 ${errors[key] ? "is-invalid" : ""}`}
      />
      <p id={`${ids[key]}-msg`} className={errors[key] ? "mt-2 text-[0.875rem] font-semibold text-ink" : hint ? "mt-2 text-[0.875rem] leading-snug text-ink-2" : "sr-only"}>
        {errors[key] ?? hint}
      </p>
    </div>
  );

  return (
    <form
      ref={form}
      noValidate
      aria-busy={busy}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="flex flex-col gap-6"
    >
      {!first && field("current", "Current password")}
      {field("next", "New password", `At least ${STAFF_PASSWORD_MIN} characters. A few unrelated words are easy to remember and hard to guess.`)}
      {field("confirm", "New password again")}
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-pressed={show}
        className="press -my-3 -ml-3 inline-flex h-11 w-fit items-center gap-2 rounded-full px-3 text-[0.875rem] font-semibold text-ink-2 hover:text-ink"
      >
        {show ? <EyeOff aria-hidden="true" className="size-4" /> : <Eye aria-hidden="true" className="size-4" />}
        {show ? "Hide passwords" : "Show passwords"}
      </button>
      {errors.form && (
        <p role="alert" className="auth-alert rounded-xl px-4 py-3 text-[0.9375rem] leading-snug">
          {errors.form}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={busy}
          className={`press inline-flex h-12 items-center justify-center gap-2 rounded-full bg-action px-6 text-[0.9375rem] font-semibold text-action-ink hover:bg-action-deep disabled:cursor-progress disabled:opacity-80 ${first ? "w-full" : ""}`}
        >
          {busy && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}
          {busy ? "Saving…" : submitText}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="press inline-flex h-12 items-center rounded-full px-5 text-[0.9375rem] font-semibold text-ink-2 hover:bg-ground-2 hover:text-ink"
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

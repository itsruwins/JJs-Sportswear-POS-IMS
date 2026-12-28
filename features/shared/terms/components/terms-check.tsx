import { PAY_DAYS } from "@/features/shared/orders/model";
import { TERMS_PATH } from "@/features/shared/terms/model";

/** The box to tick before an account can be used. The rule that costs people money is in the label itself. */
export function TermsCheck({ checked, error, onChange }: { checked: boolean; error?: string; onChange: (checked: boolean) => void }) {
  return (
    <div>
      <div className="flex gap-3">
        <input
          id="agree-terms"
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? "agree-terms-msg" : undefined}
          className="mt-0.5 size-5 shrink-0 accent-[var(--action)]"
        />
        <label htmlFor="agree-terms" className="text-[0.9375rem] leading-relaxed text-ink">
          I agree to the{" "}
          <a href={TERMS_PATH} target="_blank" className="font-semibold underline">
            Terms and Conditions
          </a>
          , including paying at least 50% within {PAY_DAYS} days once my order is approved.
        </label>
      </div>
      {error && (
        <p id="agree-terms-msg" className="mt-2 flex gap-2 text-[0.875rem] font-semibold leading-snug text-ink">
          <span aria-hidden="true" className="mt-[0.4em] size-1.5 shrink-0 rounded-full signal-dot" />
          {error}
        </p>
      )}
    </div>
  );
}

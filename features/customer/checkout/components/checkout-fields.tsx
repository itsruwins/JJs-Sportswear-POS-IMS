"use client";

import { useId, useState } from "react";
import { ROSTER_MAX, TEAM_NAME_MAX } from "@/features/shared/tickets/model";
import type { CheckoutDetails, CheckoutErrors } from "@/features/customer/checkout/validation";

/** Today in Manila as a date input value: a needed-by date can't be earlier. */
const manilaToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

const label = "text-[0.9375rem] font-semibold text-ink";

function Problem({ id, children }: { id: string; children?: string }) {
  if (!children) return null;
  return (
    <p id={id} className="mt-1.5 text-[0.875rem] font-semibold text-ink">
      {children}
    </p>
  );
}

/** The phone number and, for designs, the optional team details: the same fields at checkout and on a waiting order. */
export function CheckoutFields({
  design,
  draft,
  errors,
  onEdit,
}: {
  design: boolean;
  draft: CheckoutDetails;
  errors: CheckoutErrors;
  onEdit: (patch: Partial<CheckoutDetails>) => void;
}) {
  const id = useId();
  const [today] = useState(manilaToday);
  const players = draft.roster.split("\n").filter((l) => l.trim()).length;
  return (
    <div className="flex flex-col gap-6">
      <div className="max-w-[24rem]">
        <label htmlFor={`${id}-phone`} className={label}>
          Phone number
        </label>
        <p id={`${id}-phone-help`} className="mt-1 text-[0.875rem] text-ink-2">
          The shop calls this if it has a question about your order.
        </p>
        <input
          id={`${id}-phone`}
          name="phone"
          type="tel"
          autoComplete="tel"
          required
          maxLength={30}
          value={draft.phone}
          onChange={(e) => onEdit({ phone: e.target.value })}
          aria-invalid={!!errors.phone}
          aria-describedby={`${id}-phone-help${errors.phone ? ` ${id}-phone-error` : ""}`}
          placeholder="0917 123 4567"
          className="auth-input tabular mt-2 px-4"
        />
        <Problem id={`${id}-phone-error`}>{errors.phone}</Problem>
      </div>

      {design && (
        <fieldset className="flex flex-col gap-5 border-t border-line pt-6">
          <legend className="sr-only">Team details, optional</legend>
          <div>
            <p aria-hidden="true" className="text-[1.125rem] font-semibold text-ink">
              Team details <span className="font-normal text-ink-2">(optional)</span>
            </p>
            <p className="mt-1 max-w-[56ch] text-[0.9375rem] leading-relaxed text-ink-2">
              Fill in what you know now. You can change these until the shop approves the order.
            </p>
          </div>
          <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_12rem]">
            <div>
              <label htmlFor={`${id}-team`} className={label}>
                Team name
              </label>
              <input
                id={`${id}-team`}
                value={draft.team}
                maxLength={TEAM_NAME_MAX}
                onChange={(e) => onEdit({ team: e.target.value })}
                aria-invalid={!!errors.team}
                aria-describedby={errors.team ? `${id}-team-error` : undefined}
                placeholder="Antipolo Eagles"
                autoComplete="off"
                className="auth-input mt-2 px-4"
              />
              <Problem id={`${id}-team-error`}>{errors.team}</Problem>
            </div>
            <div>
              <label htmlFor={`${id}-date`} className={label}>
                Needed by
              </label>
              <input
                id={`${id}-date`}
                type="date"
                value={draft.neededBy}
                min={today}
                onChange={(e) => onEdit({ neededBy: e.target.value })}
                aria-invalid={!!errors.neededBy}
                aria-describedby={errors.neededBy ? `${id}-date-error` : undefined}
                className="auth-input tabular mt-2 px-4"
              />
              <Problem id={`${id}-date-error`}>{errors.neededBy}</Problem>
            </div>
          </div>
          <div>
            <div className="flex items-baseline justify-between gap-3">
              <label htmlFor={`${id}-roster`} className={label}>
                Names and numbers
              </label>
              {players > 0 && <span className="tabular text-[0.8125rem] text-ink-2">{players === 1 ? "1 player" : `${players} players`}</span>}
            </div>
            <p id={`${id}-roster-help`} className="mt-1 text-[0.875rem] text-ink-2">
              One player per line: surname, number, and size.
            </p>
            <textarea
              id={`${id}-roster`}
              value={draft.roster}
              maxLength={ROSTER_MAX}
              rows={6}
              onChange={(e) => onEdit({ roster: e.target.value })}
              aria-invalid={!!errors.roster}
              aria-describedby={`${id}-roster-help${errors.roster ? ` ${id}-roster-error` : ""}`}
              placeholder={"DELA CRUZ 7 (M)\nSANTOS 23 (L)"}
              className="auth-input mt-2 h-auto min-h-[9rem] resize-y px-4 py-3 leading-relaxed"
            />
            <Problem id={`${id}-roster-error`}>{errors.roster}</Problem>
          </div>
        </fieldset>
      )}
    </div>
  );
}

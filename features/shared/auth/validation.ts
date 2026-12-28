// Checks for changing an account's email, on the customer's Account page and the owner's.

import { checkEmail } from "@/features/shared/auth/credentials";

export type EmailDraft = { email: string; password: string };
export type EmailErrors = Partial<Record<keyof EmailDraft | "code" | "form", string>>;
export type EmailResult = { ok: true } | { ok: false; errors: EmailErrors };

/** A new email. `current` is the verified one the account has now. */
export function checkEmailChange(d: EmailDraft, current: string | null): EmailErrors {
  const e: EmailErrors = {};
  const problem = checkEmail(d.email);
  if (problem) e.email = problem;
  else if (d.email.trim().toLowerCase() === current?.toLowerCase()) e.email = "That’s already your email.";
  if (!d.password) e.password = "Enter your password.";
  return e;
}

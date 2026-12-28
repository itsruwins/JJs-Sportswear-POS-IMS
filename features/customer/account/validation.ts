// The customer's own details on the Account page: what they can change and the rules for it.
// The username can't change, and the email has its own form because a new one takes a code. Safe for client components.

import { PASSWORD_MIN, checkEmail } from "@/features/shared/auth/credentials";
import type { NameParts } from "@/features/shared/names/model";
import { checkName } from "@/features/shared/names/validation";

export type DetailsDraft = NameParts & { phone: string };
export type DetailsErrors = Partial<Record<keyof DetailsDraft, string>>;

/** Phone numbers as people type them ("0917 123 4567", "+63 917 123 4567"): 7 to 15 digits. */
export function checkPhone(phone: string) {
  if (!phone) return null;
  if (!/^[+\d][\d\s()-]*$/.test(phone)) return "Use numbers only, like 0917 123 4567.";
  const digits = phone.replace(/\D/g, "").length;
  if (digits < 7 || digits > 15) return "That number looks too short or too long. Try 0917 123 4567.";
  return null;
}

export function checkDetails(d: DetailsDraft): DetailsErrors {
  const e: DetailsErrors = checkName(d);
  const phone = checkPhone(d.phone.trim());
  if (phone) e.phone = phone;
  return e;
}

export type PasswordDraft = { current: string; next: string; confirm: string };
export type PasswordErrors = Partial<Record<keyof PasswordDraft | "form", string>>;

export function checkPassword(d: PasswordDraft): PasswordErrors {
  const e: PasswordErrors = {};
  if (!d.current) e.current = "Enter the password you use now.";
  if (d.next.length < PASSWORD_MIN) e.next = `Use at least ${PASSWORD_MIN} characters.`;
  else if (d.next === d.current) e.next = "Pick a password that’s different from your current one.";
  if (!e.next && d.confirm !== d.next) e.confirm = "This doesn’t match the new password.";
  return e;
}

export type EmailDraft = { email: string; password: string };
export type EmailErrors = Partial<Record<keyof EmailDraft | "code" | "form", string>>;

/** A new email. `current` is the one the account has now. */
export function checkEmailChange(d: EmailDraft, current: string | null): EmailErrors {
  const e: EmailErrors = {};
  const problem = checkEmail(d.email);
  if (problem) e.email = problem;
  else if (d.email.trim().toLowerCase() === current?.toLowerCase()) e.email = "That’s already your email.";
  if (!d.password) e.password = "Enter your password.";
  return e;
}

/** A profile photo: `<user id>/<uuid>.webp` in the public avatars bucket. */
export const AVATAR_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.webp$/;
export const AVATAR_SIZE = 512;

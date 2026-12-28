import { checkStaffPassword } from "@/features/shared/auth/credentials";

/** `current` is left empty when a first password is chosen right after logging in. */
export type PasswordDraft = { current: string; next: string; confirm: string };
export type PasswordErrors = Partial<Record<keyof PasswordDraft | "form", string>>;

export function checkPasswordDraft(d: PasswordDraft, username: string, first: boolean): PasswordErrors {
  const e: PasswordErrors = {};
  if (!first && !d.current) e.current = "Enter your current password.";
  const problem = checkStaffPassword(d.next, username);
  if (problem) e.next = problem;
  else if (d.next !== d.confirm) e.confirm = "These don’t match. Type the new password again.";
  return e;
}

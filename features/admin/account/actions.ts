"use server";

import { requireReadyStaff, requireStaff, type StaffProfile } from "@/features/admin/shell/session";
import { beginEmailChange, checkCurrentPassword } from "@/features/shared/auth/current-password";
import { rememberDevice, saveStaffPassword } from "@/features/shared/auth/staff-login";
import type { EmailDraft, EmailResult } from "@/features/shared/auth/validation";
import { checkPasswordDraft, type PasswordDraft, type PasswordErrors } from "./validation";

export type PasswordResult = { ok: true } | { ok: false; errors: PasswordErrors };

const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : "");
const read = (raw: PasswordDraft): PasswordDraft => ({ current: text(raw?.current), next: text(raw?.next), confirm: text(raw?.confirm) });

type Session = Awaited<ReturnType<typeof requireStaff>>;

async function save(supabase: Session["supabase"], profile: StaffProfile, password: string): Promise<PasswordResult> {
  const saved = await saveStaffPassword(supabase, profile, password);
  if (!saved.ok) return { ok: false, errors: { next: saved.message } };
  await rememberDevice();
  return { ok: true };
}

/** The password an owner or staff member has to choose before the admin opens. */
export async function chooseFirstPassword(raw: PasswordDraft): Promise<PasswordResult> {
  const { supabase, profile, gate } = await requireStaff();
  // Already done, in another tab.
  if (!gate) return { ok: true };
  // Their old password isn't asked for, so it has to have been typed moments ago.
  if (gate.stale) return { ok: false, errors: { form: "It’s been a while since you logged in. Log out, then log in again with your username." } };
  const d = read(raw);
  const errors = checkPasswordDraft(d, profile.username, true);
  if (Object.keys(errors).length) return { ok: false, errors };
  return save(supabase, profile, d.next);
}

/** A new password, after checking the current one. Stays logged in here, and logs out everywhere else. */
export async function changeStaffPassword(raw: PasswordDraft): Promise<PasswordResult> {
  const { supabase, profile } = await requireReadyStaff();
  const d = read(raw);
  const errors = checkPasswordDraft(d, profile.username, false);
  if (Object.keys(errors).length) return { ok: false, errors };
  const wrong = await checkCurrentPassword(profile, d.current);
  if (wrong) return { ok: false, errors: wrong.mine ? { current: wrong.message } : { form: wrong.message } };
  return save(supabase, profile, d.next);
}

/** The owner's email, for the code when they forget their password. Staff ask the owner instead. */
export async function startOwnerEmail(raw: EmailDraft): Promise<EmailResult> {
  const { supabase, profile } = await requireReadyStaff();
  if (profile.role !== "owner") return { ok: false, errors: { form: "Only the owner can add an email here." } };
  return beginEmailChange(supabase, profile, raw);
}

"use server";

import { createClient as createPlainClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import {
  CODE_PATTERN,
  PASSWORD_MIN,
  describeCodeError,
  describeLogInError,
  describeSendError,
  isPlaceholderEmail,
  type AuthFailure,
} from "@/features/shared/auth/credentials";
import { loginEmailFor } from "@/features/shared/auth/login-email";
import { forgetStaffPassword, matchStaffPassword, noteStaffLogin, rememberDevice, saveStaffPassword } from "@/features/shared/auth/staff-login";

export type LogInResult = { ok: true; username: string; userId: string } | { ok: false; failure: AuthFailure };
export type ResetResult = { ok: true } | { ok: false; failure: AuthFailure };

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const usernameOf = (meta: Record<string, unknown> | undefined, fallback: string) => (typeof meta?.username === "string" ? meta.username : fallback);

const CODE_FROM_OWNER = /^jj-[a-z0-9]{4}-[a-z0-9]{4}$/i;

type Session = Awaited<ReturnType<typeof createClient>>;

/** Their username when this account is the owner's or a staff member's, else null. */
async function staffUsername(supabase: Session, userId: string) {
  const { data } = await supabase.from("profiles").select("username, role").eq("id", userId).maybeSingle<{ username: string; role: string }>();
  return data && (data.role === "staff" || data.role === "owner") ? data.username : null;
}

/** Owner and staff: the password alone finds the account. */
async function staffLogIn(typed: string): Promise<LogInResult> {
  // A code from the owner is read off a screen, so its capitals don't matter.
  const password = CODE_FROM_OWNER.test(typed.trim()) ? typed.trim().toUpperCase() : typed;
  const match = await matchStaffPassword(password);
  if (!match.ok) return { ok: false, failure: { field: "password", message: match.message } };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: match.email, password });
  if (error) {
    // Changed somewhere else since they chose it, like the Supabase dashboard.
    if (error.code === "invalid_credentials") return { ok: false, failure: { field: "password", message: "That password has changed. Log in with your username." } };
    return { ok: false, failure: describeLogInError(error) };
  }
  await rememberDevice();
  return { ok: true, username: match.username, userId: match.userId };
}

/**
 * Logs in with a username or an email, or for owner and staff with only a password. The username's
 * address is looked up here, out of the browser's sight.
 */
export async function logIn(rawLogin: string, rawPassword: string): Promise<LogInResult> {
  const login = text(rawLogin, 254).trim();
  const password = text(rawPassword, 200);
  if (!password) return { ok: false, failure: { field: "password", message: "Enter your password." } };
  if (!login) return staffLogIn(password);
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email: await loginEmailFor(login), password });
  if (error) return { ok: false, failure: describeLogInError(error) };
  if (await staffUsername(supabase, data.user.id)) {
    const problem = await noteStaffLogin(data.user.id, password);
    if (problem) {
      await supabase.auth.signOut({ scope: "local" });
      return { ok: false, failure: problem };
    }
  }
  return { ok: true, username: usernameOf(data.user.user_metadata, login), userId: data.user.id };
}

/**
 * Emails a code for a new password. An account that doesn't exist, or has no verified email, gets
 * the same answer as one that does, so this can't be used to find out who has an account.
 */
export async function sendResetCode(rawLogin: string): Promise<ResetResult> {
  const login = text(rawLogin, 254).trim();
  if (!login) return { ok: false, failure: { field: "username", message: "Enter your username or email." } };
  const email = await loginEmailFor(login);
  // Mail to a placeholder address only bounces.
  if (isPlaceholderEmail(email)) return { ok: true };
  const plain = createPlainClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error } = await plain.auth.resetPasswordForEmail(email);
  if (!error) return { ok: true };
  const failure = describeSendError(error);
  // This form has one field for both.
  return { ok: false, failure: failure.field === "email" ? { ...failure, field: "username" } : failure };
}

/** Checks the emailed code, saves the new password, and leaves the person logged in. */
export async function resetPassword(rawLogin: string, rawCode: string, rawPassword: string): Promise<LogInResult> {
  const login = text(rawLogin, 254).trim();
  const code = text(rawCode, 12).replace(/\s/g, "");
  const password = text(rawPassword, 200);
  // Before the code is used up: it only works once.
  if (!CODE_PATTERN.test(code)) return { ok: false, failure: { field: "code", message: "Enter the 6 digits from the email." } };
  if (password.length < PASSWORD_MIN) return { ok: false, failure: { field: "password", message: `Use at least ${PASSWORD_MIN} characters.` } };

  const supabase = await createClient();
  const checked = await supabase.auth.verifyOtp({ email: await loginEmailFor(login), token: code, type: "recovery" });
  if (checked.error || !checked.data.user) return { ok: false, failure: describeCodeError(checked.error) };

  const { user } = checked.data;
  const staff = await staffUsername(supabase, user.id);
  const saved = staff ? await saveStaffPassword(supabase, { id: user.id, username: staff }, password) : null;
  // Where password-only login isn't set up, theirs is saved below like anyone's.
  if (staff && saved && (saved.ok || !saved.notReady)) {
    // The code is used up, so they stay logged in and the admin asks for a better password.
    if (!saved.ok) await forgetStaffPassword(user.id);
    await rememberDevice();
    return { ok: true, username: staff, userId: user.id };
  }

  const { error } = await supabase.auth.updateUser({ password });
  // "Same password" means they remembered it after all: it already works.
  if (error && error.code !== "same_password") {
    await supabase.auth.signOut({ scope: "local" });
    const message = error.code === "weak_password" ? error.message : "We couldn’t save the new password.";
    return { ok: false, failure: { field: "form", message: `${message} Send a new code and try again.` } };
  }
  return { ok: true, username: usernameOf(user.user_metadata, login), userId: user.id };
}

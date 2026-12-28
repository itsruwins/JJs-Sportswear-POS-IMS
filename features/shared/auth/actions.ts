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

export type LogInResult = { ok: true; username: string; userId: string } | { ok: false; failure: AuthFailure };
export type ResetResult = { ok: true } | { ok: false; failure: AuthFailure };

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const usernameOf = (meta: Record<string, unknown> | undefined, fallback: string) => (typeof meta?.username === "string" ? meta.username : fallback);

/** Logs in with a username or an email. The username's address is looked up here, out of the browser's sight. */
export async function logIn(rawLogin: string, rawPassword: string): Promise<LogInResult> {
  const login = text(rawLogin, 254).trim();
  const password = text(rawPassword, 200);
  if (!login) return { ok: false, failure: { field: "username", message: "Enter your username or email." } };
  if (!password) return { ok: false, failure: { field: "password", message: "Enter your password." } };
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email: await loginEmailFor(login), password });
  if (error) return { ok: false, failure: describeLogInError(error) };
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

  const { error } = await supabase.auth.updateUser({ password });
  // "Same password" means they remembered it after all: it already works.
  if (error && error.code !== "same_password") {
    await supabase.auth.signOut({ scope: "local" });
    const message = error.code === "weak_password" ? error.message : "We couldn’t save the new password.";
    return { ok: false, failure: { field: "form", message: `${message} Send a new code and try again.` } };
  }
  return { ok: true, username: usernameOf(checked.data.user.user_metadata, login), userId: checked.data.user.id };
}

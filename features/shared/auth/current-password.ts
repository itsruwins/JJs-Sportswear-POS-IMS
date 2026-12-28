import "server-only";
import { createClient as createPlainClient, type SupabaseClient } from "@supabase/supabase-js";
import { describeSendError, usernameToEmail } from "@/features/shared/auth/credentials";
import { checkEmailChange, type EmailDraft, type EmailResult } from "@/features/shared/auth/validation";

/** The signed-in person, as their profile has them. */
export type Holder = { id: string; username: string; email?: string | null; email_verified_at?: string | null };

const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 254) : "");

/**
 * What's wrong with the password someone typed to confirm a change, or null when it's right.
 * Checked on a separate client that keeps no session, so a wrong guess can't touch their sign-in.
 * `mine` is false when the problem isn't the password itself.
 */
export async function checkCurrentPassword(who: Holder, password: string): Promise<{ mine: boolean; message: string } | null> {
  const checker = createPlainClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const email = who.email_verified_at && who.email ? who.email : usernameToEmail(who.username);
  const { data, error } = await checker.auth.signInWithPassword({ email, password });
  if (error?.status === 429) return { mine: false, message: "Too many tries. Wait a few minutes, then try again." };
  if (error && !error.status) return { mine: false, message: "We couldn’t reach the shop’s server. Check your connection and try again." };
  if (error || data.user?.id !== who.id) return { mine: true, message: "That isn’t your current password." };
  await checker.auth.signOut({ scope: "local" });
  return null;
}

/** Sends a code to a new email, after checking the password. The email changes once the code is typed in. */
export async function beginEmailChange(supabase: SupabaseClient, who: Holder, raw: EmailDraft): Promise<EmailResult> {
  const d = { email: text(raw?.email).trim().toLowerCase(), password: text(raw?.password) };
  const errors = checkEmailChange(d, who.email_verified_at ? (who.email ?? null) : null);
  if (Object.keys(errors).length) return { ok: false, errors };
  const wrong = await checkCurrentPassword(who, d.password);
  if (wrong) return { ok: false, errors: wrong.mine ? { password: wrong.message } : { form: wrong.message } };
  const { error } = await supabase.auth.updateUser({ email: d.email });
  if (!error) return { ok: true };
  const failure = describeSendError(error);
  return { ok: false, errors: failure.field === "email" ? { email: failure.message } : { form: failure.message } };
}

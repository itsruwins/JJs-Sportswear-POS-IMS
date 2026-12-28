import "server-only";
import { usernameToEmail } from "@/features/shared/auth/credentials";
import { createSecretClient } from "@/lib/supabase/secret";

/**
 * The address Supabase Auth knows an account by, from what someone typed: a username or an email.
 * Never send it to the browser: it would show anyone the email behind a username.
 */
export async function loginEmailFor(login: string) {
  const typed = login.trim();
  if (typed.includes("@")) return typed.toLowerCase();
  const { data, error } = (await createSecretClient()?.rpc("login_email", { p_username: typed })) ?? { data: null, error: null };
  if (error) console.error("Username lookup failed:", error.message);
  // Without the key, or for a username nobody has: right for every account that has no verified
  // email yet, and otherwise it simply doesn't match.
  return typeof data === "string" && data ? data : usernameToEmail(typed);
}

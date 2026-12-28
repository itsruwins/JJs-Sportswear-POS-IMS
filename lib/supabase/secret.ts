import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * A Supabase client with the secret key, which skips every access rule. Only for the few database
 * functions no signed-in person may call: finding a username's login address, and the order emails.
 * Null when SUPABASE_SECRET_KEY isn't set.
 */
export function createSecretClient() {
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!key) return null;
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

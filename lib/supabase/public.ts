import { createClient } from "@supabase/supabase-js";

/** How long a visitor's copy of the catalog is reused, in seconds. */
const FRESH_FOR = 60;

/**
 * A Supabase client with no session, for what every visitor sees the same (the catalog).
 * Its reads are cached and shared between visitors, so a busy day doesn't reload the whole
 * catalog on every page view. Never use it for anything that belongs to one person.
 */
export function createPublicClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, next: { revalidate: FRESH_FOR } }) },
  });
}

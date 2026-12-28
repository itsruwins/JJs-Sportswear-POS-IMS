import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { checkStaffPassword, type AuthFailure } from "@/features/shared/auth/credentials";
import { createSecretClient } from "@/lib/supabase/secret";
import type { SupabaseClient } from "@supabase/supabase-js";

// Owner and staff log in with only a password (20261106000000_staff_password_login.sql).
// Wrong tries are counted per device once it has logged in to the admin before, and per internet
// connection until then, so a stranger on the shop's Wi-Fi can't lock the counter computer out.

export const STAFF_LOGIN_MIGRATION = "supabase/migrations/20261106000000_staff_password_login.sql";

const DEVICE_COOKIE = "jj-device";
const YEAR = 60 * 60 * 24 * 365;
const MISSING_KEY = "Password-only login isn’t set up yet. Use your username.";
const NO_APPROVAL = "Approving by password isn’t set up yet. The owner can log in and take this payment.";
const NO_ANSWER = "We couldn’t reach the shop’s server. Check your connection and try again.";

/** Scrambles a value with a key only the server has. Changing the Supabase secret key makes every device new again. */
const sign = (kind: string, value: string) => createHmac("sha256", process.env.SUPABASE_SECRET_KEY ?? "").update(`${kind}:${value}`).digest("hex");

/** The device's own id, if its cookie is one this server made. */
async function knownDevice() {
  const [id, mark] = ((await cookies()).get(DEVICE_COOKIE)?.value ?? "").split(".");
  if (!id || !mark) return null;
  const real = Buffer.from(sign("device", id));
  const given = Buffer.from(mark);
  return real.length === given.length && timingSafeEqual(real, given) ? id : null;
}

/** The visitor's address as the host reports it. A home or shop has a whole block of IPv6 addresses, so those count as one. */
async function connection() {
  const h = await headers();
  const ip = (h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0] ?? "").trim() || "unknown";
  if (!ip.includes(":") || ip.startsWith("::")) return ip;
  return ip.split("::")[0].split(":").slice(0, 4).join(":");
}

async function tryKey() {
  const device = await knownDevice();
  return device ? `device:${sign("try", device)}` : `ip:${sign("try", await connection())}`;
}

/** Remembers this device after an owner or staff member logs in on it. */
export async function rememberDevice() {
  if (!process.env.SUPABASE_SECRET_KEY || (await knownDevice())) return;
  const id = randomBytes(16).toString("hex");
  (await cookies()).set(DEVICE_COOKIE, `${id}.${sign("device", id)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: YEAR,
    path: "/",
  });
}

type Found = { user_id: string | null; email: string | null; username: string | null; tries_left: number; locked_until: string | null };
export type StaffMatch = { ok: true; userId: string; email: string; username: string } | { ok: false; message: string };

/** Finds whose password this is, counting a wrong one. `ownerOnly` is for approvals at the counter. */
export async function matchStaffPassword(password: string, ownerOnly = false): Promise<StaffMatch> {
  const secret = createSecretClient();
  if (!secret) return { ok: false, message: ownerOnly ? NO_APPROVAL : MISSING_KEY };
  const { data, error } = await secret
    .rpc("staff_log_in", { p_key: await tryKey(), p_password: password, p_owner_only: ownerOnly })
    .maybeSingle<Found>();
  // Shown in the public log in, so the missing migration (STAFF_LOGIN_MIGRATION) isn't named.
  if (error?.code === "PGRST202") return { ok: false, message: ownerOnly ? NO_APPROVAL : MISSING_KEY };
  if (error || !data) return { ok: false, message: NO_ANSWER };
  if (data.user_id && data.email && data.username) return { ok: true, userId: data.user_id, email: data.email, username: data.username };
  if (data.locked_until) {
    const minutes = Math.max(1, Math.ceil((Date.parse(data.locked_until) - Date.now()) / 60_000));
    const wait = `Too many wrong tries. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
    return { ok: false, message: ownerOnly ? `${wait}.` : `${wait}, or log in with your username.` };
  }
  const left = `${data.tries_left} ${data.tries_left === 1 ? "try" : "tries"} left.`;
  return { ok: false, message: ownerOnly ? `That isn’t an owner’s password. ${left}` : `That password isn’t right. ${left}` };
}

/**
 * After a login by username: remembers the device, and notices a password that has to be replaced.
 * Returns a problem when a code from the owner has run out; the caller then ends the session.
 */
export async function noteStaffLogin(userId: string, password: string): Promise<AuthFailure | null> {
  const { data } = (await createSecretClient()?.rpc("staff_password_seen", { p_user_id: userId, p_password: password })) ?? { data: null };
  if (data === "expired") return { field: "password", message: "That code has expired. Ask the owner for a new one." };
  await rememberDevice();
  return null;
}

/** `notReady`: this server or database can't do password-only logins yet, and nothing was changed. */
export type SaveResult = { ok: true } | { ok: false; message: string; notReady?: boolean };

/** Saves a new password for the signed-in owner or staff member, or says why it can't be used. */
export async function saveStaffPassword(supabase: SupabaseClient, who: { id: string; username: string }, password: string): Promise<SaveResult> {
  const problem = checkStaffPassword(password, who.username);
  if (problem) return { ok: false, message: problem };
  const secret = createSecretClient();
  if (!secret) return { ok: false, message: "Passwords can’t be changed yet: this server is missing SUPABASE_SECRET_KEY.", notReady: true };

  const { data: state, error: unchecked } = await secret.rpc("staff_password_check", { p_user_id: who.id, p_password: password });
  if (unchecked?.code === "PGRST202") return { ok: false, message: `This needs the latest database update (${STAFF_LOGIN_MIGRATION}).`, notReady: true };
  if (unchecked) return { ok: false, message: NO_ANSWER };
  if (state === "wait") return { ok: false, message: "Too many tries. Wait 15 minutes, then try again." };
  // Doesn't say why: that would tell them a colleague's password.
  if (state === "taken") return { ok: false, message: "That password can’t be used. Choose a different one." };

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    if (error.code === "same_password") return { ok: false, message: "Choose one that’s different from your current password." };
    if (error.code === "weak_password") return { ok: false, message: error.message || "Choose a stronger password." };
    if (error.code === "session_not_found") return { ok: false, message: "Your login has ended. Log out, then log in again." };
    return { ok: false, message: "We couldn’t save the password. Try again in a moment." };
  }
  const { error: unsaved } = await secret.rpc("save_staff_password", { p_user_id: who.id, p_password: password });
  if (unsaved) {
    console.error("Staff password:", unsaved.message);
    return { ok: false, message: "Your password changed, but it only works with your username for now. Log in with both, then choose a new one." };
  }
  return { ok: true };
}

/** Makes them choose a new password before the admin opens. */
export async function forgetStaffPassword(userId: string) {
  await createSecretClient()?.rpc("forget_staff_password", { p_user_id: userId });
}

// No letters or digits that look alike (0/O, 1/I/L, 5/S, 2/Z, 8/B).
const CODE_LETTERS = "34679ACDEFGHJKMNPQRTUVWXY";

/** A one-time code like JJ-4K9T-M7QR: easy to read out, too many to guess. */
export function oneTimeCode() {
  let picked = "";
  while (picked.length < 8) {
    for (const byte of randomBytes(16)) {
      // Dropping the top of the range keeps every letter equally likely.
      if (byte < 250 && picked.length < 8) picked += CODE_LETTERS[byte % 25];
    }
  }
  return `JJ-${picked.slice(0, 4)}-${picked.slice(4)}`;
}

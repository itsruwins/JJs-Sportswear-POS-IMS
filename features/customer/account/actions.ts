"use server";

import { revalidatePath } from "next/cache";
import { beginEmailChange, checkCurrentPassword } from "@/features/shared/auth/current-password";
import type { EmailDraft, EmailResult } from "@/features/shared/auth/validation";
import {
  AVATAR_PATH,
  checkDetails,
  checkPassword,
  type DetailsDraft,
  type DetailsErrors,
  type PasswordDraft,
  type PasswordErrors,
} from "./validation";
import { requireVerifiedCustomer } from "@/features/customer/shell/session";
import { nameToRow, toSuffix } from "@/features/shared/names/model";

export type DetailsResult = { ok: true } | { ok: false; errors: DetailsErrors & { form?: string } };
export type PasswordResult = { ok: true } | { ok: false; errors: PasswordErrors };
export type PhotoResult = { ok: true; url: string | null } | { ok: false; message: string };

const text = (v: unknown) => (typeof v === "string" ? v : "");

/** Name (in parts) and phone. The username stays as it is; full_name is rebuilt by the database. */
export async function saveDetails(raw: DetailsDraft): Promise<DetailsResult> {
  const { supabase, profile } = await requireVerifiedCustomer();
  const d: DetailsDraft = {
    firstName: text(raw?.firstName),
    middleName: text(raw?.middleName),
    lastName: text(raw?.lastName),
    suffix: toSuffix(text(raw?.suffix)),
    phone: text(raw?.phone),
  };
  if (text(raw?.suffix) && !d.suffix) return { ok: false, errors: { suffix: "Pick a suffix from the list." } };
  const errors = checkDetails(d);
  if (Object.keys(errors).length) return { ok: false, errors };
  const { error } = await supabase
    .from("profiles")
    .update({ ...nameToRow(d), phone: d.phone.trim().replace(/\s+/g, " ") || null })
    .eq("id", profile.id);
  // PGRST204: no such column, so the name-parts update (20261030000000) hasn't run yet.
  if (error?.code === "PGRST204") return { ok: false, errors: { form: "Saving names needs the latest database update. Ask the shop to run it, then try again." } };
  if (error) return { ok: false, errors: { form: "We couldn’t save your details. Check your connection and try again." } };
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Sends a code to a new email. The email changes once the code is typed in. */
export async function startEmailChange(raw: EmailDraft): Promise<EmailResult> {
  const { supabase, profile } = await requireVerifiedCustomer();
  return beginEmailChange(supabase, profile, raw);
}

/** A new password, after checking the current one. Stays signed in. */
export async function changePassword(raw: PasswordDraft): Promise<PasswordResult> {
  const { supabase, profile } = await requireVerifiedCustomer();
  const d = { current: text(raw?.current), next: text(raw?.next), confirm: text(raw?.confirm) };
  const errors = checkPassword(d);
  if (Object.keys(errors).length) return { ok: false, errors };

  const wrong = await checkCurrentPassword(profile, d.current);
  if (wrong) return { ok: false, errors: wrong.mine ? { current: wrong.message } : { form: wrong.message } };

  const { error } = await supabase.auth.updateUser({ password: d.next });
  if (error) {
    if (error.code === "weak_password") return { ok: false, errors: { next: error.message || "Choose a stronger password." } };
    if (error.code === "same_password") return { ok: false, errors: { next: "Pick a password that’s different from your current one." } };
    return { ok: false, errors: { form: "We couldn’t change your password. Try again in a moment." } };
  }
  return { ok: true };
}

/** Points the profile at a photo just uploaded to the avatars bucket, and clears out older ones. */
export async function setPhoto(path: string): Promise<PhotoResult> {
  const { supabase, profile } = await requireVerifiedCustomer();
  if (typeof path !== "string" || !AVATAR_PATH.test(path) || !path.startsWith(`${profile.id}/`)) return { ok: false, message: "That photo didn’t upload. Try again." };
  const url = supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
  const { error } = await supabase.from("profiles").update({ avatar_url: url }).eq("id", profile.id);
  if (error) return { ok: false, message: "We couldn’t save your photo. Try again." };
  await clearOldPhotos(supabase, profile.id, path);
  revalidatePath("/", "layout");
  return { ok: true, url };
}

export async function removePhoto(): Promise<PhotoResult> {
  const { supabase, profile } = await requireVerifiedCustomer();
  const { error } = await supabase.from("profiles").update({ avatar_url: null }).eq("id", profile.id);
  if (error) return { ok: false, message: "We couldn’t remove your photo. Try again." };
  await clearOldPhotos(supabase, profile.id, null);
  revalidatePath("/", "layout");
  return { ok: true, url: null };
}

type Supabase = Awaited<ReturnType<typeof requireVerifiedCustomer>>["supabase"];
async function clearOldPhotos(supabase: Supabase, uid: string, keep: string | null) {
  const { data } = await supabase.storage.from("avatars").list(uid, { limit: 100 });
  const old = (data ?? []).map((f) => `${uid}/${f.name}`).filter((p) => p !== keep);
  if (old.length) await supabase.storage.from("avatars").remove(old);
}

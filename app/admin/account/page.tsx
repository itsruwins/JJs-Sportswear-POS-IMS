import type { Metadata } from "next";
import { AccountView } from "@/features/admin/account/components/account-view";
import { requireStaff } from "@/features/admin/shell/session";

export const metadata: Metadata = { title: "Your account" };

/** The signed-in owner's or staff member's password, and the owner's email for resetting it. */
export default async function AdminAccountPage() {
  const { profile } = await requireStaff();
  return (
    <div className="mx-auto max-w-[80rem] px-4 pt-8 sm:px-6 sm:pt-10 lg:px-10">
      <h1 className="voice-display text-[clamp(2.25rem,5vw,3.5rem)]">Your account</h1>
      <p className="mt-2 text-[0.9375rem] text-ink-2">@{profile.username}</p>
      <AccountView
        username={profile.username}
        isOwner={profile.role === "owner"}
        email={profile.email}
        emailVerified={Boolean(profile.email_verified_at)}
      />
    </div>
  );
}

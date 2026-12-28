"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { changeStaffPassword, startOwnerEmail } from "@/features/admin/account/actions";
import { AccountPassword } from "@/features/admin/account/components/account-password";
import { AuthEmail } from "@/features/shared/auth/components/auth-email";

/** An owner's or staff member's own account: the password, and for owners the email that resets it. */
export function AccountView({ username, isOwner, email, emailVerified }: { username: string; isOwner: boolean; email: string | null; emailVerified: boolean }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);

  return (
    <div className="mt-10 grid gap-12 lg:grid-cols-2 lg:gap-16">
      <section aria-labelledby="password-title">
        <h2 id="password-title" className="voice-display border-b border-line pb-3 text-[1.75rem]">
          Password
        </h2>
        <div className="mt-6">
          {open ? (
            <AccountPassword
              username={username}
              save={changeStaffPassword}
              onSaved={() => {
                setOpen(false);
                setDone(true);
              }}
              submit="Change password"
              onCancel={() => setOpen(false)}
            />
          ) : (
            <>
              <p role="status" className="text-[0.9375rem] text-ink-2">
                {done ? (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                    <Check aria-hidden="true" className="size-4 shrink-0" />
                    Password changed. Your other devices have to log in again.
                  </span>
                ) : (
                  "This is all you need to open the admin. Change it if someone else might know it."
                )}
              </p>
              <button
                type="button"
                onClick={() => {
                  setOpen(true);
                  setDone(false);
                }}
                className="press mt-4 inline-flex h-11 items-center rounded-full px-5 text-[0.9375rem] font-semibold text-ink shadow-[inset_0_0_0_1.5px_var(--ink)] hover:bg-ground-2"
              >
                Change password
              </button>
              {!isOwner && <p className="mt-4 text-[0.875rem] text-ink-2">Forgot it? Ask the owner for a one-time code.</p>}
            </>
          )}
        </div>
      </section>
      {isOwner && (
        <AuthEmail
          email={email}
          verified={emailVerified}
          start={startOwnerEmail}
          text={{
            verified: "Verified. If you forget your password, the reset code goes here.",
            missing: "Add an email so you can reset your password if you ever forget it.",
            changed: "Email saved. If you forget your password, the reset code goes here.",
          }}
        />
      )}
    </div>
  );
}

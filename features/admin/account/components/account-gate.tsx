"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { chooseFirstPassword } from "@/features/admin/account/actions";
import { AccountPassword } from "@/features/admin/account/components/account-password";
import { Wordmark } from "@/features/shared/ui/wordmark";
import { createClient } from "@/lib/supabase/client";

/**
 * Stands in for every admin page until this owner or staff member has chosen their own password.
 * After that, the password alone logs them in.
 */
export function AccountGate({ username, stale }: { username: string; stale: boolean }) {
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const [opening, startOpening] = useTransition();

  const logOut = async (to: string) => {
    setLeaving(true);
    await createClient().auth.signOut({ scope: "local" }).catch(() => {});
    window.location.assign(to);
  };

  return (
    <>
      <header className="mx-auto flex h-16 w-full max-w-[80rem] items-center justify-between px-4 sm:px-6 lg:px-10">
        <Wordmark compact bar />
        <button
          type="button"
          onClick={() => logOut("/")}
          disabled={leaving}
          className="press -mr-3 inline-flex h-11 items-center rounded-full px-3 text-[0.9375rem] font-semibold text-ink hover:bg-ground-2 disabled:opacity-60"
        >
          Log out
        </button>
      </header>
      <main id="main" className="mx-auto w-full max-w-[30rem] flex-1 px-4 pb-20 pt-8 sm:px-6 sm:pt-14">
        <h1 className="voice-display text-[clamp(2.25rem,5vw,3rem)]">{stale ? "Log in again" : "Choose your password"}</h1>
        <p className="mb-8 mt-3 text-[1.0625rem] leading-relaxed text-ink-2">
          {stale
            ? "The admin now opens with only a password, so you need to choose a new one. Log in with your username first, so we know it’s you."
            : "From now on this password is all you need to open the admin. No username. Keep it to yourself: whoever knows it is you."}
        </p>
        {stale ? (
          <button
            type="button"
            onClick={() => logOut("/?auth=login&next=/admin&by=username")}
            disabled={leaving}
            className="press inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-action px-6 text-[1rem] font-semibold text-action-ink hover:bg-action-deep disabled:cursor-progress disabled:opacity-80"
          >
            {leaving && <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />}
            Log in again
          </button>
        ) : (
          <AccountPassword
            username={username}
            first
            save={chooseFirstPassword}
            onSaved={() => startOpening(() => router.refresh())}
            busyAfter={opening}
            submit="Save and open the admin"
          />
        )}
      </main>
    </>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { IDLE_LIMIT, IDLE_WARNING, lastActive, markActive } from "@/features/shared/auth/idle";
import { createClient } from "@/lib/supabase/client";

const ACTIVITY = ["pointerdown", "keydown", "wheel", "touchmove"] as const;

/**
 * Logs out after an hour nobody uses the admin, with a minute's warning first so a sale in progress
 * isn't lost. Checked by the clock, so a computer that slept through the hour logs out when it wakes.
 */
export function AdminIdle() {
  const ref = useRef<HTMLDialogElement>(null);
  // Seconds left while the warning shows; 0 once logged out; null the rest of the time.
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    let out = false;
    let marked = 0;
    if (!lastActive()) markActive();

    const check = () => {
      if (out) return;
      const remaining = IDLE_LIMIT - (Date.now() - lastActive());
      if (remaining > 0) return setLeft(remaining <= IDLE_WARNING ? Math.ceil(remaining / 1000) : null);
      out = true;
      setLeft(0);
      const here = window.location.pathname + window.location.search;
      createClient()
        .auth.signOut({ scope: "local" })
        .catch(() => {})
        .finally(() => window.location.replace(`/?auth=login&next=${encodeURIComponent(here)}`));
    };
    const onActivity = () => {
      // The hour may have run out while the computer slept: waking it isn't using it.
      if (out || Date.now() - marked < 1000 || Date.now() - lastActive() >= IDLE_LIMIT) return;
      marked = Date.now();
      markActive();
    };

    const first = window.setTimeout(check, 0);
    const every = window.setInterval(check, 1000);
    document.addEventListener("visibilitychange", check);
    for (const type of ACTIVITY) window.addEventListener(type, onActivity, { capture: true, passive: true });
    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
      document.removeEventListener("visibilitychange", check);
      for (const type of ACTIVITY) window.removeEventListener(type, onActivity, { capture: true });
    };
  }, []);

  const showing = left !== null;
  const out = left === 0;
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (showing && !dialog.open) dialog.showModal();
    else if (!showing && dialog.open) dialog.close();
  }, [showing]);

  const stay = () => {
    markActive();
    setLeft(null);
  };

  return (
    <dialog
      ref={ref}
      role="alertdialog"
      aria-labelledby="idle-title"
      aria-describedby="idle-text"
      onCancel={(e) => {
        e.preventDefault();
        if (!out) stay();
      }}
      // Once logged out, the page behind is hidden too.
      className={`auth-dialog ${out ? "backdrop:bg-ground!" : ""}`}
    >
      <div className="auth-sheet px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-6 sm:px-7 sm:pb-7">
        <h2 id="idle-title" className="voice-display text-[1.875rem]">
          {out ? "Logged out" : "Still there?"}
        </h2>
        <p id="idle-text" className="mt-3 text-[0.9375rem] leading-relaxed text-ink-2">
          {out ? "Nobody used the admin for an hour. Opening the log in…" : "Nobody has used the admin for almost an hour. Anything you haven’t saved will be lost when it logs out."}
        </p>
        {!out && (
          <>
            {/* Not announced every second; the text above already says what happens. */}
            <p aria-hidden="true" className="tabular mt-4 text-[1rem] font-semibold text-ink">
              Logging out in {left ?? 0} {left === 1 ? "second" : "seconds"}
            </p>
            <button
              type="button"
              autoFocus
              onClick={stay}
              className="press mt-5 inline-flex h-12 w-full items-center justify-center rounded-xl bg-action px-5 text-[1rem] font-semibold text-action-ink hover:bg-action-deep"
            >
              Stay logged in
            </button>
          </>
        )}
      </div>
    </dialog>
  );
}

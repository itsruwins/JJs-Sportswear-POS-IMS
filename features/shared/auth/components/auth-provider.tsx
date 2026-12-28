"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CUSTOMER_HOME, isCustomerPath } from "@/lib/paths";
import { createClient } from "@/lib/supabase/client";
import { markActive } from "@/features/shared/auth/idle";
import { AuthDialog, type AuthMode, type AuthReason } from "./auth-dialog";

type AuthContextValue = {
  /**
   * Open the account sheet. Signed-in visitors see their account instead of a form.
   * `next` is a customer or admin page to go to after signing in (instead of the default);
   * `reason` makes the sheet say why an account is needed. On the way to the admin the log in asks
   * only for a password, unless `byUsername`.
   */
  openAuth: (mode: AuthMode, opts?: { next?: string; reason?: AuthReason; byUsername?: boolean }) => void;
  username: string | null;
  /** True for staff and the owner, who have an admin to go to. */
  isStaff: boolean;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

/** For parts that also show where there's no sheet to open (a signed-in customer's pages): null there. */
export const useOptionalAuth = () => useContext(AuthContext);

type SheetState = { open: boolean; mode: AuthMode; reason?: AuthReason; passwordOnly: boolean; nonce: number };

const ADMIN_PATH = "/admin";

async function fetchIsStaff(userId: string) {
  const { data } = await createClient().from("profiles").select("role").eq("id", userId).single<{ role: string }>();
  return data?.role === "staff" || data?.role === "owner";
}

export function AuthProvider({
  children,
  onCustomerSignedIn,
}: {
  children: React.ReactNode;
  /** Runs after a customer signs in, before their next page opens (the guest cart moves over). */
  onCustomerSignedIn?: () => Promise<void>;
}) {
  const [username, setUsername] = useState<string | null>(null);
  const [isStaff, setIsStaff] = useState(false);
  const [sheet, setSheet] = useState<SheetState>({ open: false, mode: "signup", passwordOnly: false, nonce: 0 });
  // Where to go after logging in, when an admin or customer page sent the visitor here.
  const nextPath = useRef<string | null>(null);

  const openAuth = useCallback<AuthContextValue["openAuth"]>((mode, { next, reason, byUsername } = {}) => {
    // Every opening starts over, so closing a checkout sheet can't steer a later plain log in.
    nextPath.current = next && (next.startsWith(ADMIN_PATH) || isCustomerPath(next)) ? next : null;
    setSheet((s) => ({ open: true, mode, reason, passwordOnly: Boolean(next?.startsWith(ADMIN_PATH)) && !byUsername, nonce: s.nonce + 1 }));
  }, []);

  useEffect(() => {
    const supabase = createClient();
    const read = (meta: Record<string, unknown> | undefined) =>
      typeof meta?.username === "string" ? meta.username : null;

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUsername(read(session?.user.user_metadata));
      const userId = session?.user.id;
      // Supabase calls made inside this callback can deadlock the client; defer them.
      setTimeout(() => {
        if (userId) fetchIsStaff(userId).then(setIsStaff);
        else setIsStaff(false);
      }, 0);
    });

    // /admin and the customer pages send visitors without a session here with ?auth=login&next=<page>.
    let openTimer: number | undefined;
    const params = new URLSearchParams(window.location.search);
    if (params.get("auth") === "login") {
      const next = params.get("next") ?? undefined;
      // Clean the URL only once the sheet opens: if this effect is torn down first (React's
      // dev double-run), the next run still finds the request and opens it.
      openTimer = window.setTimeout(() => {
        window.history.replaceState(null, "", window.location.pathname + window.location.hash);
        openAuth("login", { next, byUsername: params.get("by") === "username" });
      }, 0);
    }

    return () => {
      window.clearTimeout(openTimer);
      data.subscription.unsubscribe();
    };
  }, [openAuth]);

  const handleSignedIn = useCallback(async (name: string, userId: string) => {
    setUsername(name);
    const staff = await fetchIsStaff(userId);
    setIsStaff(staff);
    // A failed move doesn't block signing in: the cart stays on the device and moves on the next page.
    if (!staff) await onCustomerSignedIn?.().catch(() => {});
    // The admin's hour without activity starts now, not when it was last used.
    if (staff) markActive();
    // Staff go to the admin; customers to the page they asked for, or the shop.
    const next = nextPath.current;
    if (staff) window.location.assign(next?.startsWith(ADMIN_PATH) ? next : ADMIN_PATH);
    else window.location.assign(next && isCustomerPath(next) ? next : CUSTOMER_HOME);
  }, [onCustomerSignedIn]);

  const signOut = useCallback(async () => {
    await createClient().auth.signOut();
    setUsername(null);
    setIsStaff(false);
  }, []);

  const value = useMemo(() => ({ openAuth, username, isStaff, signOut }), [openAuth, username, isStaff, signOut]);

  return (
    <AuthContext.Provider value={value}>
      {children}
      <AuthDialog
        open={sheet.open}
        mode={sheet.mode}
        reason={sheet.reason}
        passwordOnly={sheet.passwordOnly}
        nonce={sheet.nonce}
        username={username}
        isStaff={isStaff}
        onSignedIn={handleSignedIn}
        onSignOut={signOut}
        onClose={() => setSheet((s) => ({ ...s, open: false }))}
      />
    </AuthContext.Provider>
  );
}

/** A button that opens the account sheet; usable from server components. */
export function AuthButton({
  mode,
  next,
  className,
  children,
}: {
  mode: AuthMode;
  /** Where to go after signing in, instead of the default. */
  next?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const { openAuth } = useAuth();
  return (
    <button type="button" onClick={() => openAuth(mode, { next })} className={className} aria-haspopup="dialog">
      {children}
    </button>
  );
}

/**
 * A link to a page that needs an account. Signed-in people just follow it; a visitor gets the
 * account sheet right here, which says why and then goes on to the page.
 */
export function MemberLink({
  href,
  reason,
  className,
  children,
}: {
  href: string;
  reason: AuthReason;
  className?: string;
  children: React.ReactNode;
}) {
  const auth = useOptionalAuth();
  if (!auth || auth.username) {
    return (
      <Link href={href} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <button type="button" onClick={() => auth.openAuth("signup", { next: href, reason })} aria-haspopup="dialog" className={className}>
      {children}
    </button>
  );
}

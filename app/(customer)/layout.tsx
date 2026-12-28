import type { Metadata } from "next";
import { AccountVerify } from "@/features/customer/account/components/account-verify";
import { ChatWidget } from "@/features/customer/chat/components/chat-widget";
import { CustomerDock } from "@/features/customer/shell/components/customer-dock";
import { CustomerTopBar } from "@/features/customer/shell/components/customer-top-bar";
import { SHOP } from "@/lib/shop";
import { fetchChatUnread } from "@/features/customer/chat/data";
import { mergeGuestCart } from "@/features/customer/cart/actions";
import { CartMerge } from "@/features/customer/cart/components/cart-merge";
import { fetchViewerCartCount } from "@/features/customer/cart/data";
import { readGuestCart } from "@/features/customer/cart/guest";
import { VisitorTopBar } from "@/features/customer/shell/components/visitor-top-bar";
import { SiteFooter } from "@/features/landing/components/site-footer";
import { AuthProvider } from "@/features/shared/auth/components/auth-provider";
import { givenName, initials, getViewer } from "@/features/customer/shell/session";

export const metadata: Metadata = {
  // "Shop · J&J Crafts & Sportswear"; a page without its own title shows the name alone.
  title: { absolute: SHOP.name, template: `%s · ${SHOP.name}` },
  robots: { index: false, follow: false },
};

export default async function CustomerLayout({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  const { supabase, profile, gate } = viewer;

  // Visitors (and staff having a look) get the shop and the cart under the landing page's bar.
  // Every other page here calls requireCustomer, which sends them to log in.
  if (!profile) {
    return (
      <AuthProvider onCustomerSignedIn={mergeGuestCart}>
        <SkipLink />
        <VisitorTopBar cartCount={await fetchViewerCartCount(viewer)} />
        <main id="main" className="flex-1 pb-20">
          {children}
        </main>
        <SiteFooter />
      </AuthProvider>
    );
  }

  // Nothing in the account opens until its email is verified and the Terms are agreed to. The page
  // they asked for keeps its address, and shows once that's done.
  if (gate) {
    return (
      <>
        <SkipLink />
        {/* A new state starts the step over: a code was sent, or only the Terms are left. */}
        <AccountVerify key={`${gate.needsEmail}-${gate.needsTerms}-${gate.pendingEmail}`} username={profile.username} email={profile.email} gate={gate} />
      </>
    );
  }

  const [chatUnread, cartCount, guestCart] = await Promise.all([
    fetchChatUnread(supabase, profile.id),
    fetchViewerCartCount(viewer),
    readGuestCart(),
  ]);
  const unread = chatUnread ?? 0;
  const firstName = givenName(profile);

  return (
    <>
      <SkipLink />
      {guestCart.length > 0 && <CartMerge />}
      <CustomerTopBar
        userId={profile.id}
        avatarUrl={profile.avatar_url}
        username={profile.username}
        fullName={profile.full_name}
        initials={initials(profile.full_name, profile.username)}
        cartCount={cartCount}
      />
      {/* Room for the dock on phones and tablets; desktop has no dock. */}
      {/* Phones keep room for the chat bubble too, above the home indicator. */}
      <main id="main" className="flex-1 pb-[calc(9.5rem+env(safe-area-inset-bottom))] sm:pb-40 lg:pb-20">
        {children}
      </main>
      <CustomerDock />
      {/* Chat with the shop: a bubble over every page instead of a tab. */}
      <ChatWidget uid={profile.id} firstName={firstName} initialUnread={unread} hours={SHOP.hours} />
    </>
  );
}

function SkipLink() {
  return (
    <a
      href="#main"
      className="sr-only fixed left-4 top-3 z-[var(--z-skip)] rounded-lg bg-ink px-4 py-2 text-ground focus:not-sr-only"
    >
      Skip to content
    </a>
  );
}

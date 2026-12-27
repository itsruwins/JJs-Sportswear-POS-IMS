import type { Metadata } from "next";
import { LiveRefresh } from "@/features/shared/ui/live-refresh";
import { CartView } from "@/features/customer/cart/components/cart-view";
import { fetchCart, fetchGuestCart } from "@/features/customer/cart/data";
import { readGuestCart } from "@/features/customer/cart/guest";
import { fetchOpenTickets } from "@/features/customer/tickets/data";
import { getViewer } from "@/features/customer/shell/session";

export const metadata: Metadata = { title: "Cart" };

// Stock and prices change under a cart; the page follows them.
const LIVE_TABLES = ["products", "product_variants"] as const;

export default async function CartPage() {
  const { supabase, profile } = await getViewer();
  if (!profile) {
    const { lines, error } = await fetchGuestCart(supabase, await readGuestCart());
    return <CartView lines={error ? [] : lines} problem={error ? "error" : null} openTickets={{ ready: null, design: null }} guest />;
  }

  const [{ lines, error, missing }, openTickets] = await Promise.all([fetchCart(supabase, profile.id), fetchOpenTickets(supabase, profile.id)]);
  return (
    <>
      <LiveRefresh tables={LIVE_TABLES} />
      <CartView lines={lines} problem={missing ? "missing" : error ? "error" : null} openTickets={openTickets} />
    </>
  );
}

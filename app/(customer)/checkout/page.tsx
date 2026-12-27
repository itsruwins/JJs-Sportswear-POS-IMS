import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LiveRefresh } from "@/features/shared/ui/live-refresh";
import { fetchCart } from "@/features/customer/cart/data";
import { buyable } from "@/features/customer/cart/model";
import { CheckoutView } from "@/features/customer/checkout/components/checkout-view";
import { fetchWaitingCount } from "@/features/customer/checkout/data";
import { requireCustomer } from "@/features/customer/shell/session";
import { MAX_WAITING } from "@/features/shared/orders/model";

export const metadata: Metadata = { title: "Check out" };

// Prices and stock can change while the form is filled in; the page follows them.
const LIVE_TABLES = ["products", "product_variants"] as const;

export default async function CheckoutPage({ searchParams }: PageProps<"/checkout">) {
  const kind = (await searchParams).for === "ready" ? "ready" : "design";
  const { supabase, profile } = await requireCustomer();
  const [{ lines: cart }, { waiting, missing }] = await Promise.all([fetchCart(supabase, profile.id), fetchWaitingCount(supabase, profile.id)]);

  const mine = cart.filter((l) => (kind === "design" ? l.item?.madeToOrder : !l.item?.madeToOrder));
  // The same lines and quantities the database will take: what can be bought, at most what's in stock.
  const lines = mine.flatMap(({ item, quantity, ...l }) =>
    item && buyable({ ...l, item, quantity })
      ? [{ name: item.name, size: item.size, color: item.color, price: item.price, quantity: item.madeToOrder ? quantity : Math.min(quantity, item.stock) }]
      : [],
  );
  // Nothing to check out (already sent, or it all sold out): the cart says why.
  if (lines.length === 0) redirect("/cart");
  const wanted = mine.reduce((n, l) => n + l.quantity, 0);
  const trimmed = lines.reduce((n, l) => n + l.quantity, 0) < wanted;

  return (
    <>
      <LiveRefresh tables={LIVE_TABLES} />
      <CheckoutView kind={kind} lines={lines} phone={profile.phone ?? ""} full={waiting >= MAX_WAITING} missing={missing} trimmed={trimmed} />
    </>
  );
}

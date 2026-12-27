import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { LiveRefresh } from "@/features/shared/ui/live-refresh";
import { ShopOrderView } from "@/features/customer/checkout/components/checkout-order-view";
import { fetchMyShopOrder } from "@/features/customer/checkout/data";
import { pageShell } from "@/features/customer/shell/components/page-parts";
import { requireCustomer } from "@/features/customer/shell/session";

export const metadata: Metadata = { title: "Order" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIVE_TABLES = ["shop_orders"] as const;

export default async function ShopOrderPage({ params }: PageProps<"/orders/shop/[id]">) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, profile } = await requireCustomer();
  const { order, error } = await fetchMyShopOrder(supabase, profile.id, id);
  if (error) {
    return (
      <div className={pageShell}>
        <p role="alert" className="auth-alert max-w-[46rem] rounded-2xl px-5 py-4 text-[0.9375rem]">
          We couldn’t load this order just now. Check your connection, then refresh the page.
        </p>
      </div>
    );
  }
  if (!order) notFound();
  // Once it's approved, its ticket leads to the order: the code to show, and when to pay by.
  if (order.ticketCode) redirect(`/orders/tickets/${order.ticketCode}`);
  return (
    <>
      <LiveRefresh tables={LIVE_TABLES} />
      <ShopOrderView order={order} />
    </>
  );
}

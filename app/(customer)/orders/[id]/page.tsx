import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LiveRefresh } from "@/features/shared/ui/live-refresh";
import { OrderDetailView } from "@/features/customer/orders/components/order-detail";
import { pageShell } from "@/features/customer/shell/components/page-parts";
import { SHOP } from "@/lib/shop";
import { ORDER_TABLES } from "@/features/shared/orders/tables";
import { fetchMyOrder } from "@/features/customer/orders/data";
import { fetchProviders } from "@/features/shared/payments/data";
import { ticketQr } from "@/features/customer/tickets/qr";
import { requireCustomer } from "@/features/customer/shell/session";

export const metadata: Metadata = { title: "Order" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function OrderPage({ params, searchParams }: PageProps<"/orders/[id]">) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, profile } = await requireCustomer();
  const sp = await searchParams;
  const [{ order, error }, { providers }] = await Promise.all([fetchMyOrder(supabase, id), fetchProviders(supabase)]);
  if (error) {
    return (
      <div className={pageShell}>
        <p role="alert" className="auth-alert mx-auto max-w-[46rem] rounded-2xl px-5 py-4 text-[0.9375rem]">
          We couldn’t load this order just now. Check your connection, then refresh the page.
        </p>
      </div>
    );
  }
  if (!order) notFound();
  // The code works at the counter until the order is handed over or stopped.
  const qr = order.ticketCode && ["accepted", "in_progress", "ready"].includes(order.status) ? await ticketQr(order.ticketCode) : null;
  // Rendered per request: how much time is left to pay is decided at this visit.
  // eslint-disable-next-line react-hooks/purity
  const now = Date.now();
  const flash = sp.sent ? "sent" : sp.saved ? "saved" : null;
  return (
    <>
      <LiveRefresh tables={ORDER_TABLES} />
      <OrderDetailView
        order={order}
        flash={flash}
        qr={qr}
        now={now}
        uid={profile.id}
        providers={providers.filter((p) => p.isActive && p.acceptsOnline)}
        pickup={{ name: SHOP.name, address: SHOP.address, city: SHOP.city, hours: SHOP.hours, phone: SHOP.phone }}
      />
    </>
  );
}

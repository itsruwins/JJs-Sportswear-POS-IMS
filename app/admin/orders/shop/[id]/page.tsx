import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LiveRefresh } from "@/features/shared/ui/live-refresh";
import { ApprovalView } from "@/features/admin/approvals/components/approval-view";
import { fetchShopOrder } from "@/features/admin/approvals/data";
import { VIEWS } from "@/features/admin/orders/data";
import { requireStaff } from "@/features/admin/shell/session";
import { SHOP_ORDERS_MIGRATION } from "@/features/shared/orders/model";

export const metadata: Metadata = { title: "Order" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The customer can cancel or change details, and stock can move, while the owner decides.
const LIVE_TABLES = ["shop_orders", "counter_tickets", "product_variants", "products"] as const;

export default async function ShopOrderPage({ params, searchParams }: PageProps<"/admin/orders/shop/[id]">) {
  const { supabase, profile } = await requireStaff();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { order, error, migrated } = await fetchShopOrder(supabase, id);
  if (error) {
    return (
      <div className="mx-auto max-w-[80rem] px-4 pt-8 sm:px-6 sm:pt-10 lg:px-10">
        <p role="alert" className="auth-alert rounded-2xl px-5 py-4 text-[0.9375rem]">
          {migrated ? "We couldn’t load this order just now. Refresh the page to try again." : `Approving orders needs the latest database update (${SHOP_ORDERS_MIGRATION}).`}
        </p>
      </div>
    );
  }
  if (!order) notFound();
  const from = (await searchParams).from;
  return (
    <>
      <LiveRefresh tables={LIVE_TABLES} />
      <ApprovalView order={order} isOwner={profile.role === "owner"} now={new Date()} backView={VIEWS.find((v) => v.id === from)?.id ?? "open"} />
    </>
  );
}

import { STATUS_LABEL, type OrderStatus } from "@/features/admin/orders/data";

/** The status in words. Checked-out orders are approved; custom requests are accepted. */
export const statusLabel = (status: OrderStatus, shop = false) => (shop && status === "accepted" ? "Approved" : STATUS_LABEL[status]);

/**
 * An order's status. Amber marks what's waiting on the shop (a new order to review, or a
 * partly paid one whose time is up, which the owner decides);
 * the rest are ink, filled once the order is ready to hand over, muted once it's closed.
 */
export function StatusPill({ status, progress, overdue, shop }: { status: OrderStatus; progress?: number; overdue?: boolean; shop?: boolean }) {
  const base = "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[0.75rem] font-semibold";
  const tone =
    status === "pending" || overdue
      ? "bg-signal text-signal-ink"
      : status === "ready"
        ? "bg-ink text-ground"
        : status === "accepted" || status === "in_progress"
          ? "text-ink shadow-[inset_0_0_0_1px_var(--ink)]"
          : "bg-ground-2 text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]";
  return (
    <span className={`${base} ${tone}`}>
      {overdue ? "Time to pay is up" : statusLabel(status, shop)}
      {status === "in_progress" && progress !== undefined && <span className="tabular font-normal">· {progress}/5</span>}
    </span>
  );
}

const TZ = "Asia/Manila";

/** "3 h ago", "Yesterday", "Oct 2". Server-rendered, so it reads the same on every device. */
export function ago(iso: string, now = new Date()) {
  const mins = Math.round((now.getTime() - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", timeZone: TZ }).format(new Date(iso));
}

export function when(iso: string) {
  return new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: TZ }).format(new Date(iso));
}

export function personName(p: { username: string; full_name: string | null } | null) {
  return p?.full_name?.trim() || (p ? `@${p.username}` : "Unknown customer");
}

/** Who an order is for: the customer's account, or the walk-in buyer from the counter. */
export function buyerName(o: { customer: { username: string; full_name: string | null } | null; walk_in: { name: string } | null }) {
  return o.customer ? personName(o.customer) : o.walk_in ? `${o.walk_in.name} (walk-in)` : personName(null);
}

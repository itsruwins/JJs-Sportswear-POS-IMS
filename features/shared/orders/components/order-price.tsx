import { formatPeso } from "@/features/shared/catalog/catalog";
import { lineTotal, type Pricing } from "@/features/shared/orders/pricing";

/** What a custom order's price is made of, and the shop's reason for it. The total goes right under it. */
export function PriceBreakdown({ pricing }: { pricing: Pricing }) {
  return (
    <ul className="divide-y divide-line border-b border-line text-[0.9375rem]">
      {pricing.lines.map((l, i) => (
        <li key={i} className="flex items-baseline justify-between gap-4 py-2.5">
          <span className="min-w-0 break-words text-ink">
            {l.label}
            {l.quantity > 1 && (
              <span className="tabular block text-[0.8125rem] text-ink-2">
                {l.quantity} × {formatPeso(l.price)}
              </span>
            )}
          </span>
          <span className="tabular shrink-0 text-ink">{formatPeso(lineTotal(l))}</span>
        </li>
      ))}
    </ul>
  );
}

export function PriceReason({ pricing, title }: { pricing: Pricing; title: string }) {
  return (
    <div className="rounded-xl bg-ground-2 px-4 py-3 shadow-[inset_0_0_0_1px_var(--line)]">
      <p className="text-[0.8125rem] font-semibold text-ink">{title}</p>
      <p className="mt-1 whitespace-pre-line break-words text-[0.9375rem] leading-relaxed text-ink-2">{pricing.reason}</p>
    </div>
  );
}

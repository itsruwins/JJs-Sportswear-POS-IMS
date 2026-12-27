"use client";

import { useState } from "react";
import { Check, LoaderCircle } from "lucide-react";
import { approveOrder, rejectOrder } from "@/features/admin/approvals/actions";
import { Outcome, ReasonDialog, useAction } from "@/features/admin/orders/components/order-actions";

/** The owner's answer: approve the whole order, or reject the whole order with a reason. */
export function ApprovalActions({ id, blocked }: { id: string; blocked: boolean }) {
  const { busy, result, run } = useAction(id);
  const [rejecting, setRejecting] = useState(false);
  const shape = "press inline-flex h-12 items-center justify-center gap-2 rounded-xl px-6 text-[1rem] font-semibold disabled:opacity-50";
  return (
    <div>
      <div className="flex flex-wrap gap-2.5">
        {!blocked && (
          <button
            type="button"
            aria-disabled={!!busy}
            onClick={() => run("approve", () => approveOrder(id))}
            className={`${shape} bg-action text-action-ink hover:bg-action-deep`}
          >
            {busy === "approve" ? <LoaderCircle aria-hidden="true" className="size-4 animate-spin" /> : <Check aria-hidden="true" className="size-4" strokeWidth={2.5} />}
            {busy === "approve" ? "Approving…" : "Approve order"}
          </button>
        )}
        <button
          type="button"
          aria-disabled={!!busy}
          onClick={() => setRejecting(true)}
          className={`${shape} ${blocked ? "bg-ink text-ground hover:opacity-90" : "text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-ground-2"}`}
        >
          Reject order
        </button>
      </div>
      <Outcome result={result} />
      <ReasonDialog
        open={rejecting}
        title="Reject this order?"
        body="The customer sees your reason, and the items go back to their cart so they can change them and order again."
        label="Why can’t the shop take it?"
        placeholder="For example: size L is sold out until next week."
        confirm="Reject order"
        onClose={() => setRejecting(false)}
        onConfirm={(reason) => run("reject", () => rejectOrder(id, reason), { quiet: true })}
      />
    </div>
  );
}

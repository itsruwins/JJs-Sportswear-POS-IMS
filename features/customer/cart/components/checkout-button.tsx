"use client";

import { ArrowRight } from "lucide-react";
import { useAuth } from "@/features/shared/auth/components/auth-provider";

/** A visitor's way on from the cart: the first and only place shopping asks for an account. */
export function CheckoutButton({ disabled }: { disabled: boolean }) {
  const { openAuth } = useAuth();
  return (
    <div>
      <button
        type="button"
        onClick={() => openAuth("login", { next: "/cart", reason: "checkout" })}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-describedby="checkout-note"
        className="press inline-flex h-14 w-full items-center justify-center gap-2 rounded-full bg-action px-6 text-[1rem] font-semibold text-action-ink hover:bg-action-deep disabled:bg-ground-2 disabled:text-ink-2 disabled:shadow-[inset_0_0_0_1px_var(--line)]"
      >
        Check out
        <ArrowRight aria-hidden="true" className="size-[1.125rem]" />
      </button>
      <p id="checkout-note" className="mt-3 text-[0.875rem] leading-relaxed text-ink-2">
        {disabled ? "Nothing in your cart can be ordered right now." : "You’ll log in or create an account next. Your cart comes with you."}
      </p>
    </div>
  );
}

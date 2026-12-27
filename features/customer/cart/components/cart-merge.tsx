"use client";

import { useEffect } from "react";
import { mergeGuestCart } from "@/features/customer/cart/actions";

let running = false;

/**
 * Moves a cart that's still on the device into the account. Logging in already does this; this
 * covers the times it couldn't (the connection dropped right after the password went through).
 */
export function CartMerge() {
  useEffect(() => {
    if (running) return;
    running = true;
    mergeGuestCart()
      .catch(() => {})
      .finally(() => {
        running = false;
      });
  }, []);
  return null;
}

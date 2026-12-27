"use client";

import { usePathname } from "next/navigation";
import { MessageCircle } from "lucide-react";
import { useOptionalAuth } from "@/features/shared/auth/components/auth-provider";
import { openChat, type OpenChatDetail } from "@/features/customer/chat/data";

/** Opens the chat bubble's panel from a page: tagged with an order, or started with a product's name.
 *  A visitor has no chat yet, so they get the account sheet and come back to this page. */
export function AskShop({ label, detail, className = "" }: { label: string; detail: OpenChatDetail; className?: string }) {
  const auth = useOptionalAuth();
  const pathname = usePathname();
  const ask = () => (auth ? auth.openAuth("signup", { next: pathname, reason: "chat" }) : openChat(detail));
  return (
    <button type="button" onClick={ask} className={`press inline-flex items-center justify-center gap-2 ${className}`}>
      <MessageCircle aria-hidden="true" className="size-[1.125rem]" strokeWidth={1.9} />
      {label}
    </button>
  );
}

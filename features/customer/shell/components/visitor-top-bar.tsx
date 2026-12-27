"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/features/shared/auth/components/auth-provider";
import { Wordmark } from "@/features/shared/ui/wordmark";
import { CartButton } from "@/features/customer/cart/components/cart-button";
import { CUSTOMER_HOME, isActiveTab } from "@/features/customer/shell/nav";
import { SHOP } from "@/lib/shop";

/** Sections of the landing page, reachable from the shop too. Wide screens only; phones scroll to them. */
const SECTIONS = [
  { href: "/#orders", label: "Custom orders" },
  { href: "/#studio", label: "AI studio" },
];

/**
 * The bar over the pages anyone can open: the landing page, and the shop and cart before logging
 * in. One bar, so nothing moves when a visitor goes from one to the other.
 */
export function VisitorTopBar({ cartCount }: { cartCount: number }) {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const { openAuth, username, isStaff } = useAuth();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className="site-nav sticky top-0" data-scrolled={scrolled}>
      <nav aria-label="Main" className="mx-auto flex h-16 max-w-[80rem] items-center gap-2 px-4 sm:gap-4 sm:px-6 lg:px-10">
        <Link href="/" className="press -ml-1 flex rounded-lg px-1 py-1" aria-label={`${SHOP.name} home`}>
          <Wordmark compact bar />
        </Link>

        <ul className="flex items-center sm:ml-2">
          <li>
            <Link href={CUSTOMER_HOME} aria-current={isActiveTab(CUSTOMER_HOME, pathname) ? "page" : undefined} className="visitor-link press">
              Shop
            </Link>
          </li>
          {SECTIONS.map((s) => (
            <li key={s.href} className="hidden lg:block">
              <Link href={s.href} className="visitor-link press">
                {s.label}
              </Link>
            </li>
          ))}
        </ul>

        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <CartButton count={cartCount} current={isActiveTab("/cart", pathname)} />
          {username ? (
            <>
              {/* Log out lives in the account sheet behind the username. */}
              <button
                type="button"
                onClick={() => openAuth("login")}
                aria-haspopup="dialog"
                className="press hidden h-11 max-w-[11rem] truncate rounded-full px-4 text-[0.9375rem] font-semibold text-ink hover:bg-ground-2 sm:block"
              >
                @{username}
              </button>
              <Link
                href={isStaff ? "/admin" : "/account"}
                className="press inline-flex h-11 items-center whitespace-nowrap rounded-full px-4 text-[0.9375rem] font-semibold text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-ground-2"
              >
                {isStaff ? "Open admin" : "Account"}
              </Link>
            </>
          ) : (
            <button
              type="button"
              onClick={() => openAuth("login", { next: pathname === "/" ? undefined : pathname })}
              aria-haspopup="dialog"
              className="press h-11 whitespace-nowrap rounded-full px-4 text-[0.9375rem] font-semibold text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-ground-2"
            >
              Log in
            </button>
          )}
        </div>
      </nav>
    </header>
  );
}

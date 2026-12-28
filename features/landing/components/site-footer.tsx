import Link from "next/link";
import { AuthButton } from "@/features/shared/auth/components/auth-provider";
import { ThemeButton } from "@/features/shared/ui/theme-button";
import { Wordmark } from "@/features/shared/ui/wordmark";
import { TERMS_PATH } from "@/features/shared/terms/model";
import { SHOP } from "@/lib/shop";

const SHOP_DETAILS: { label: string; value: string; href?: string }[] = [
  { label: "Visit", value: `${SHOP.address}, ${SHOP.city}` },
  { label: "Hours", value: SHOP.hours ?? "" },
  { label: "Call", value: SHOP.phone ?? "", href: `tel:${SHOP.phone?.replace(/\s/g, "")}` },
  { label: "Message", value: `${SHOP.facebook} on Facebook` },
  { label: "Email", value: SHOP.email, href: `mailto:${SHOP.email}` },
];

const LINKS = [
  { href: "/shop", label: "Shop" },
  { href: "/#orders", label: "Custom orders" },
  { href: "/#studio", label: "AI studio" },
  { href: TERMS_PATH, label: "Terms" },
];

const link = "inline-flex min-h-11 items-center text-ink-2 transition-colors hover:text-ink hover:underline";

/** Under the landing page, and under the shop and cart for visitors. */
export function SiteFooter() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto grid max-w-[80rem] gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1fr_auto] lg:px-10">
        <div>
          <Wordmark />
          <dl className="mt-6 grid gap-x-10 gap-y-3 text-[0.9375rem] lg:grid-cols-2">
            {SHOP_DETAILS.map((d) => (
              <div key={d.label} className="flex gap-3">
                <dt className="w-[4.5rem] shrink-0 font-semibold text-ink">{d.label}</dt>
                <dd className="min-w-0 break-words text-ink-2">
                  {d.href ? (
                    <a href={d.href} className="tabular -my-3 inline-block py-3 transition-colors hover:text-ink hover:underline">
                      {d.value}
                    </a>
                  ) : (
                    d.value
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>
        <nav aria-label="Footer">
          <ul className="grid grid-cols-2 gap-x-8 text-[0.9375rem]">
            {LINKS.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className={link}>
                  {l.label}
                </Link>
              </li>
            ))}
            <li>
              <AuthButton mode="signup" className={link}>
                Create account
              </AuthButton>
            </li>
            <li>
              <AuthButton mode="login" className={link}>
                Log in
              </AuthButton>
            </li>
          </ul>
        </nav>
      </div>
      <div className="mx-auto max-w-[80rem] px-4 pb-8 sm:px-6 lg:px-10">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-line pt-4 text-[0.875rem] text-ink-2">
          <p>© 2026 {SHOP.name}</p>
          <div className="-mx-3 flex items-center gap-2">
            <AuthButton mode="login" next="/admin" className={`${link} px-3`}>
              Staff log in
            </AuthButton>
            <ThemeButton named />
          </div>
        </div>
      </div>
    </footer>
  );
}

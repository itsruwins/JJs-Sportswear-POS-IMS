import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { mergeGuestCart } from "@/features/customer/cart/actions";
import { fetchViewerCartCount } from "@/features/customer/cart/data";
import { VisitorTopBar } from "@/features/customer/shell/components/visitor-top-bar";
import { getViewer } from "@/features/customer/shell/session";
import { fetchPicks } from "@/features/customer/shop/data";
import { AiStudio } from "@/features/landing/components/ai-studio";
import { LandingHero } from "@/features/landing/components/landing-hero";
import { OrderBoard } from "@/features/landing/components/order-board";
import { ProductPicks } from "@/features/landing/components/product-picks";
import { SiteFooter } from "@/features/landing/components/site-footer";
import { GRID_PICKS, GRID_SIZE, HERO_PICK } from "@/features/landing/picks";
import { AuthProvider, MemberLink } from "@/features/shared/auth/components/auth-provider";
import { createPublicClient } from "@/lib/supabase/public";

const shell = "mx-auto w-full max-w-[80rem] px-4 sm:px-6 lg:px-10";
const sectionTitle = "voice-display text-[clamp(2.25rem,5vw,4rem)]";

export default async function Home() {
  const [viewer, { products }] = await Promise.all([getViewer(), fetchPicks(createPublicClient(), [...GRID_PICKS, HERO_PICK])]);
  const hero = products.find((p) => p.id === HERO_PICK) ?? products[0] ?? null;
  const grid = products.filter((p) => p.id !== hero?.id).slice(0, GRID_SIZE);

  return (
    <AuthProvider onCustomerSignedIn={mergeGuestCart}>
      <a
        href="#main"
        className="sr-only fixed left-4 top-3 z-[var(--z-skip)] rounded-lg bg-ink px-4 py-2 text-ground focus:not-sr-only"
      >
        Skip to content
      </a>
      <VisitorTopBar cartCount={await fetchViewerCartCount(viewer)} />

      <main id="main" className="flex-1">
        <section aria-labelledby="hero-title" className={`${shell} pb-20 pt-8 sm:pt-12 lg:pb-28`}>
          <LandingHero product={hero} />
        </section>

        <section id="products" aria-labelledby="products-title" className={`${shell} pb-20 lg:pb-28`}>
          <div className="mb-8 flex items-end justify-between gap-6 lg:mb-10">
            <div>
              <h2 id="products-title" className={sectionTitle}>
                Shop the designs
              </h2>
              <p className="mt-3 max-w-[52ch] text-[1.0625rem] leading-relaxed text-ink-2">
                Every design is made to order in the sizes your team needs.
              </p>
            </div>
            <Link
              href="/shop"
              className="press -mr-3 inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-[1.0625rem] font-semibold text-ink hover:bg-ground-2"
            >
              See all
              <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
          </div>
          <ProductPicks products={grid} />
        </section>

        <section id="orders" aria-labelledby="orders-title" className="border-t border-line py-20 lg:py-28">
          <div className={shell}>
            <h2 id="orders-title" className={sectionTitle}>
              How a custom order works
            </h2>
            <p className="mb-8 mt-3 max-w-[56ch] text-[1.0625rem] leading-relaxed text-ink-2 lg:mb-10">
              Follow your order on your phone, from the first sketch to pickup. You’re notified each time it moves, and questions go to
              the chat inside the order.
            </p>
            <OrderBoard />
            <MemberLink
              href="/orders/new"
              reason="custom-order"
              className="press mt-8 inline-flex h-12 items-center gap-2 rounded-full bg-ink px-6 text-[1rem] font-semibold text-ground hover:opacity-90"
            >
              Start a custom order
              <ArrowRight aria-hidden="true" className="size-4" />
            </MemberLink>
          </div>
        </section>

        <section id="studio" aria-labelledby="studio-title" className="bg-ground-2 py-20 lg:py-28">
          <div className={shell}>
            <h2 id="studio-title" className={`${sectionTitle} mb-10 max-w-[16ch] lg:mb-12`}>
              Pick it. See it on a jersey.
            </h2>
            <AiStudio />
          </div>
        </section>
      </main>

      <SiteFooter />
    </AuthProvider>
  );
}

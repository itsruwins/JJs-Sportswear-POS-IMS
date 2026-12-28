import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { mergeGuestCart } from "@/features/customer/cart/actions";
import { fetchViewerCartCount } from "@/features/customer/cart/data";
import { VisitorTopBar } from "@/features/customer/shell/components/visitor-top-bar";
import { getViewer } from "@/features/customer/shell/session";
import { fetchPicks } from "@/features/customer/shop/data";
import { AiStudio } from "@/features/landing/components/ai-studio";
import { LandingHero } from "@/features/landing/components/landing-hero";
import { OrderSteps } from "@/features/landing/components/order-steps";
import { ProductPicks } from "@/features/landing/components/product-picks";
import { SetFeature } from "@/features/landing/components/set-feature";
import { SiteFooter } from "@/features/landing/components/site-footer";
import { GRID_PICKS, GRID_SIZE, SET_PICK, WALL_PICKS } from "@/features/landing/picks";
import { AuthProvider, MemberLink } from "@/features/shared/auth/components/auth-provider";
import { createPublicClient } from "@/lib/supabase/public";

const shell = "mx-auto w-full max-w-[80rem] px-4 sm:px-6 lg:px-10";
const sectionTitle = "voice-display text-[clamp(2.25rem,4.6vw,3.75rem)] text-ink";

export default async function Home() {
  const [viewer, { products }] = await Promise.all([
    getViewer(),
    fetchPicks(createPublicClient(), [...GRID_PICKS, ...WALL_PICKS.flat(), SET_PICK]),
  ]);
  const byId = new Map(products.map((p) => [p.id, p]));
  const grid = products.filter((p) => p.featured || GRID_PICKS.includes(p.id)).slice(0, GRID_SIZE);
  const inGrid = new Set(grid.map((p) => p.id));
  const wall = WALL_PICKS.map((row) => row.flatMap((id) => byId.get(id) ?? []).filter((p) => p.front && !inGrid.has(p.id)));
  const set = byId.get(SET_PICK);
  const prices = products.filter((p) => p.madeToOrder).map((p) => p.priceMin);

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
        <LandingHero rows={wall} from={prices.length ? Math.min(...prices) : null} />

        <section id="products" aria-labelledby="products-title" className={`${shell} py-20 lg:py-28`}>
          <div className="mb-10 flex items-end justify-between gap-6 lg:mb-14">
            <h2 id="products-title" className={sectionTitle}>
              Pick a design
            </h2>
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

        {set && (
          <section aria-labelledby="set-title" className="bg-ground-2 py-20 lg:py-28">
            <div className={shell}>
              <SetFeature product={set} />
            </div>
          </section>
        )}

        <section id="orders" aria-labelledby="orders-title" className="py-20 lg:py-28">
          <div className={`${shell} grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-12`}>
            <div>
              <h2 id="orders-title" className={sectionTitle}>
                How ordering works
              </h2>
              <MemberLink
                href="/orders/new"
                reason="custom-order"
                className="press mt-8 hidden h-12 items-center gap-2 rounded-full bg-ink px-6 text-[1.0625rem] font-semibold text-ground hover:opacity-90 lg:inline-flex"
              >
                Start a custom order
                <ArrowRight aria-hidden="true" className="size-4" />
              </MemberLink>
            </div>
            <OrderSteps />
            <MemberLink
              href="/orders/new"
              reason="custom-order"
              className="press inline-flex h-12 items-center gap-2 justify-self-start rounded-full bg-ink px-6 text-[1.0625rem] font-semibold text-ground hover:opacity-90 lg:hidden"
            >
              Start a custom order
              <ArrowRight aria-hidden="true" className="size-4" />
            </MemberLink>
          </div>
        </section>

        <section id="studio" aria-labelledby="studio-title" className="bg-ground-2 py-20 lg:py-28">
          <div className={shell}>
            <AiStudio />
          </div>
        </section>
      </main>

      <SiteFooter />
    </AuthProvider>
  );
}

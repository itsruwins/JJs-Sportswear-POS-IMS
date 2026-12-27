import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { MemberLink } from "@/features/shared/auth/components/auth-provider";
import { priceLabel } from "@/features/customer/shop/components/shop-parts";
import type { ShopProduct } from "@/features/customer/shop/model";
import { SHOP } from "@/lib/shop";

/** The headline, the two ways in, and one real design, large. */
export function LandingHero({ product }: { product: ShopProduct | null }) {
  return (
    <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-14">
      <div>
        <h1 id="hero-title" className="voice-display text-[clamp(3.25rem,8.4vw,6.5rem)] text-ink">
          <span className="block">Design it.</span>
          <span className="block">Track it.</span>
          <span className="block text-accent">Wear it.</span>
        </h1>
        <p className="mt-6 max-w-[42ch] text-[1.0625rem] leading-relaxed text-ink-2 sm:text-[1.125rem]">
          Custom team jerseys and sportswear, made by {SHOP.name} in Legazpi. Pick one of the shop’s designs or make your own.
        </p>
        <div className="mt-8 flex flex-wrap gap-2.5 sm:gap-3">
          <Link
            href="/shop"
            className="press inline-flex h-[3.25rem] items-center gap-2 rounded-full bg-action px-5 text-[1rem] sm:px-7 sm:text-[1.0625rem] font-semibold text-action-ink hover:bg-action-deep"
          >
            Shop products
            <ArrowRight aria-hidden="true" className="size-[1.125rem]" />
          </Link>
          <MemberLink
            href="/design"
            reason="studio"
            className="press inline-flex h-[3.25rem] items-center rounded-full px-5 text-[1rem] sm:px-7 sm:text-[1.0625rem] font-semibold text-ink shadow-[inset_0_0_0_1.5px_var(--ink)] hover:bg-ground-2"
          >
            Design your own
          </MemberLink>
        </div>
      </div>

      {product?.front && (
        <Link href={`/shop/${product.id}`} className="shop-card group block rounded-[2rem]">
          <div className="shop-tile shop-featured relative aspect-square sm:aspect-[5/4] lg:aspect-[4/5] lg:max-h-[40rem] lg:w-full">
            <Image
              src={product.front}
              alt={`${product.name} jersey, front view`}
              fill
              preload
              sizes="(min-width: 80rem) 36rem, (min-width: 64rem) 48vw, 100vw"
              className="shop-tile-art object-contain !p-[6%] !pb-[14%]"
            />
            {/* The backdrop stays light in both themes, so its text uses card ink. */}
            <span className="absolute inset-x-0 bottom-0 flex items-baseline justify-between gap-4 px-6 pb-5 text-card-ink sm:px-8 sm:pb-6">
              <span className="text-[1.0625rem] font-semibold">{product.name}</span>
              <span className="tabular text-[1.0625rem] font-semibold">{priceLabel(product)}</span>
            </span>
          </div>
        </Link>
      )}
    </div>
  );
}

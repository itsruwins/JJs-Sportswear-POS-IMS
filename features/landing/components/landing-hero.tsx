import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { formatPeso } from "@/features/shared/catalog/catalog";
import type { ShopProduct } from "@/features/customer/shop/model";

/**
 * The first screen: the shop's own jerseys edge to edge, the slogan, and one button. The wall is a
 * picture for the eye and the pointer; the same jerseys are in the shop, one tap away, so it stays
 * out of the tab order and out of screen readers.
 */
export function LandingHero({ rows, from }: { rows: ShopProduct[][]; /** The lowest price of a jersey. */ from: number | null }) {
  const wall = rows.filter((r) => r.length > 0);
  return (
    <section aria-labelledby="hero-title" className="landing-hero">
      {wall.length > 0 && (
        <div aria-hidden="true" className="landing-wall">
          {wall.map((row, r) => (
            <div key={r} className="landing-wall-row">
              {row.map((p, i) => (
                <Link key={p.id} href={`/shop/${p.id}`} tabIndex={-1} className="landing-wall-jersey">
                  <Image
                    src={p.front!}
                    alt=""
                    fill
                    sizes="(min-width: 64rem) 13rem, 9rem"
                    // The middle ones are on every screen; the rest load only where they show.
                    loading={Math.abs(i - (row.length - 1) / 2) < 2 ? "eager" : "lazy"}
                    className="object-contain"
                  />
                </Link>
              ))}
            </div>
          ))}
        </div>
      )}

      <div className="mx-auto w-full max-w-[80rem] px-4 sm:px-6 lg:px-10">
        <h1 id="hero-title" className="landing-slogan voice-display text-ink">
          <span>Design it.</span> <span>Track it.</span> <span className="text-accent">Wear it.</span>
        </h1>
        <div className="mt-4 flex flex-col gap-5 sm:mt-5 md:flex-row md:items-center md:justify-between md:gap-10">
          <p className="max-w-[46ch] text-[1.0625rem] leading-relaxed text-ink-2 lg:text-[1.1875rem]">
            Custom basketball jerseys for your team, made to order in Legazpi City{from ? `, from ${formatPeso(from)}` : ""}.
          </p>
          <Link
            href="/shop"
            className="press inline-flex h-[3.25rem] shrink-0 items-center justify-center gap-2 rounded-full bg-action px-8 text-[1.0625rem] font-semibold text-action-ink hover:bg-action-deep"
          >
            Shop jerseys
            <ArrowRight aria-hidden="true" className="size-[1.125rem]" />
          </Link>
        </div>
      </div>
    </section>
  );
}

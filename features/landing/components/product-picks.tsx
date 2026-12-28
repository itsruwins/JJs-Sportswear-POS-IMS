import Image from "next/image";
import Link from "next/link";
import { priceLabel } from "@/features/customer/shop/components/shop-parts";
import { photoView, type ShopProduct } from "@/features/customer/shop/model";

const SIZES = "(min-width: 80rem) 18rem, (min-width: 48rem) 24vw, 46vw";

/**
 * A few of the shop's products: photo, name, price. Designs are cut out, so they sit straight on
 * the page, and a mouse over one turns it to its back. Anything else keeps the photo backdrop.
 */
export function ProductPicks({ products }: { products: ShopProduct[] }) {
  if (products.length === 0) {
    return (
      <p className="max-w-[48ch] text-[1.0625rem] leading-relaxed text-ink-2">
        The products didn’t load just now. Refresh the page, or{" "}
        <Link href="/shop" className="font-semibold text-ink underline">
          open the shop
        </Link>
        .
      </p>
    );
  }
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-6 md:grid-cols-4 lg:gap-x-10 lg:gap-y-16">
      {products.map((p) => {
        const back = p.madeToOrder ? photoView(p.images, "upper-back") : null;
        return (
          <li key={p.id}>
            <Link href={`/shop/${p.id}`} className={`landing-pick group block rounded-xl ${p.madeToOrder ? "" : "shop-card"}`}>
              <div className={`relative aspect-[5/8] ${p.madeToOrder ? "" : "shop-tile"}`} data-turns={!!back}>
                {p.front && (
                  <Image src={p.front} alt="" fill sizes={SIZES} className={p.madeToOrder ? "landing-cutout landing-pick-front object-contain" : "shop-tile-art object-contain"} />
                )}
                {back && <Image src={back} alt="" fill sizes={SIZES} className="landing-cutout landing-pick-back object-contain" />}
              </div>
              <div className="pt-4">
                <h3 className="text-[1.0625rem] font-semibold leading-snug text-ink">{p.name}</h3>
                <p className="tabular mt-0.5 text-[1.0625rem] text-ink-2">{priceLabel(p)}</p>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

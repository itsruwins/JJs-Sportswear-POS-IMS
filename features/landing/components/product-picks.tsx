import Image from "next/image";
import Link from "next/link";
import { priceLabel } from "@/features/customer/shop/components/shop-parts";
import type { ShopProduct } from "@/features/customer/shop/model";

/** A few of the shop's products: photo, name, price. Two across on phones, four on wide screens. */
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
    <ul className="grid grid-cols-2 gap-x-3 gap-y-8 sm:gap-x-5 md:grid-cols-4 md:gap-y-12">
      {products.map((p) => (
        <li key={p.id}>
          <Link href={`/shop/${p.id}`} className="shop-card group block rounded-[1.125rem]">
            <div className="shop-tile aspect-[4/5]">
              {p.front && (
                <Image
                  src={p.front}
                  alt=""
                  fill
                  sizes="(min-width: 80rem) 18rem, (min-width: 48rem) 24vw, 48vw"
                  className="shop-tile-art object-contain !p-[7%]"
                />
              )}
            </div>
            <div className="px-0.5 pb-1 pt-3">
              <h3 className="text-[1rem] font-semibold leading-snug text-ink">{p.name}</h3>
              <p className="tabular mt-0.5 text-[1rem] text-ink-2">{priceLabel(p)}</p>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { formatPeso } from "@/features/shared/catalog/catalog";
import { photoView, type ShopProduct } from "@/features/customer/shop/model";

/** What a style is called here; the shop's own name ("NBA cut · Set") for any it adds later. */
const STYLE_TEXT: Record<string, { title: string; cut: string }> = {
  "NBA cut · Set": { title: "Jersey and shorts", cut: "NBA cut" },
  "Normal cut · Set": { title: "Jersey and shorts", cut: "Normal cut" },
  "NBA cut · Upper": { title: "Jersey only", cut: "NBA cut" },
  "Normal cut · Upper": { title: "Jersey only", cut: "Normal cut" },
};

/** One design as it's really ordered: the back, the front, the shorts, and what each way costs. */
export function SetFeature({ product: p }: { product: ShopProduct }) {
  const views = (["upper-front", "upper-back", "lower-front"] as const).map((v) => photoView(p.images, v));
  if (!views.every(Boolean)) return null;
  const [front, back, shorts] = views as string[];
  const styles = p.colors.map((style) => {
    const prices = p.variants.filter((v) => v.color === style).map((v) => v.price);
    const [min, max] = [Math.min(...prices), Math.max(...prices)];
    return { style, ...(STYLE_TEXT[style] ?? { title: style, cut: "" }), price: min === max ? formatPeso(min) : `From ${formatPeso(min)}` };
  });
  const sizes = p.sizes.length > 1 ? `Sizes ${p.sizes[0]} to ${p.sizes[p.sizes.length - 1]}.` : null;

  return (
    <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-20">
      <div className="landing-set" role="img" aria-label={`The ${p.name} set: the front and back of the jersey, and the shorts.`}>
        <Image src={back} alt="" width={1025} height={1646} sizes="(min-width: 64rem) 22rem, 44vw" className="landing-cutout landing-set-back" />
        <Image src={front} alt="" width={934} height={1570} sizes="(min-width: 64rem) 22rem, 44vw" className="landing-cutout landing-set-front" />
        <Image src={shorts} alt="" width={1002} height={1087} sizes="(min-width: 64rem) 20rem, 40vw" className="landing-cutout landing-set-shorts" />
      </div>

      <div>
        <h2 id="set-title" className="voice-display text-[clamp(2.25rem,4.6vw,3.75rem)] text-ink">
          Order the full set, or just the jersey
        </h2>
        <p className="mt-4 max-w-[44ch] text-[1.0625rem] leading-relaxed text-ink-2">
          Your team name, surnames, and numbers are printed into the fabric. {sizes}
        </p>
        <dl className="mt-8 border-t border-line">
          {styles.map((s) => (
            <div key={s.style} className="flex items-baseline justify-between gap-6 border-b border-line py-4">
              <dt className="text-[1.0625rem] font-semibold text-ink">
                {s.title}
                {s.cut && <span className="ml-2 font-normal text-ink-2">{s.cut}</span>}
              </dt>
              <dd className="tabular text-[1.0625rem] font-semibold text-ink">{s.price}</dd>
            </div>
          ))}
        </dl>
        <Link
          href={`/shop/${p.id}`}
          className="press mt-8 inline-flex h-12 items-center gap-2 rounded-full bg-ink px-6 text-[1.0625rem] font-semibold text-ground hover:opacity-90"
        >
          View this design
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </div>
    </div>
  );
}

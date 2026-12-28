import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Wordmark } from "@/features/shared/ui/wordmark";
import { TERMS_SECTIONS, TERMS_SUMMARY, TERMS_VERSION } from "@/features/shared/terms/model";
import { SHOP } from "@/lib/shop";

const updated = new Intl.DateTimeFormat("en-PH", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(TERMS_VERSION));

/** The Terms, opened from the sign-up form, the verify screen, and the footer. */
export function TermsView() {
  return (
    <>
      <header className="mx-auto flex h-16 w-full max-w-[46rem] items-center px-4 sm:px-6">
        <Link href="/" className="press -ml-1 flex rounded-lg px-1 py-1" aria-label={`${SHOP.name} home`}>
          <Wordmark compact bar />
        </Link>
      </header>
      <main id="main" className="mx-auto w-full max-w-[46rem] flex-1 px-4 pb-20 pt-8 sm:px-6 sm:pt-12">
        <h1 className="voice-display text-[clamp(2.25rem,5vw,3.5rem)]">Terms and Conditions</h1>
        <p className="mt-3 text-[1.0625rem] text-ink-2">Updated {updated}</p>

        <section aria-labelledby="short-title" className="mt-10 rounded-[1.25rem] bg-ground-2 px-5 py-6 shadow-[inset_0_0_0_1px_var(--line)] sm:px-7 sm:py-7">
          <h2 id="short-title" className="text-[1.375rem] font-semibold leading-snug text-ink">
            The short version
          </h2>
          <ul className="mt-5 flex flex-col gap-5">
            {TERMS_SUMMARY.map((s) => (
              <li key={s.title}>
                <h3 className="text-[1.0625rem] font-semibold leading-snug text-ink">{s.title}</h3>
                <p className="mt-1 text-[1rem] leading-relaxed text-ink-2">{s.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <h2 className="voice-display mt-14 text-[2rem]">The full terms</h2>
        <ol className="mt-2 flex flex-col">
          {TERMS_SECTIONS.map((s, i) => (
            <li key={s.title} className="border-t border-line py-7 first:border-t-0">
              <h3 className="text-[1.1875rem] font-semibold leading-snug text-ink">
                {i + 1}. {s.title}
              </h3>
              <ul className="mt-3 flex list-disc flex-col gap-2.5 pl-5 text-[1rem] leading-relaxed text-ink marker:text-ink-2">
                {s.items.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </li>
          ))}
        </ol>

        <p className="border-t border-line pt-7 text-[1rem] leading-relaxed text-ink-2">
          Questions? Call {SHOP.phone} or visit the shop, {SHOP.hours}.
        </p>
        <Link
          href="/"
          className="press mt-6 inline-flex h-11 items-center gap-2 rounded-full px-5 text-[0.9375rem] font-semibold text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-ground-2"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Back to the shop
        </Link>
      </main>
    </>
  );
}

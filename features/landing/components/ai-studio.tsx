"use client";

import { useState } from "react";
import Image from "next/image";
import { ArrowRight } from "lucide-react";
import { MemberLink } from "@/features/shared/auth/components/auth-provider";

// Real designs from the AI studio, made from exactly these picks.
const SAMPLES = [
  {
    name: "Angular shards",
    colors: ["#F3F4F2", "#1D2A48", "#C3302D"],
    src: "/landing/studio-shards.webp",
    alt: "A white sleeveless basketball jersey, front and back, with navy and red angular shards rising from the hem, MAYON BLAZERS and 23 on the front, DELA CRUZ and 23 on the back.",
  },
  {
    name: "Brush strokes",
    colors: ["#6A1F2B", "#F2C230", "#F3F4F2"],
    src: "/landing/studio-brush.webp",
    alt: "A maroon sleeveless basketball jersey, front and back, with gold diagonal brush strokes, the team logo on the left chest, MAYON BLAZERS and 11 on the front, VILLANUEVA and 11 on the back.",
  },
];

/**
 * The AI studio, on two designs it made. Tapping one cross-fades the picture (they're stacked, so
 * nothing jumps), and the button opens the studio (sign-in first for visitors).
 */
export function AiStudio() {
  const [active, setActive] = useState(0);

  return (
    <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] lg:gap-12">
      <div className="lg:order-2">
        <div className="relative aspect-[3/2]">
          {SAMPLES.map((s, i) => (
            <Image
              key={s.src}
              src={s.src}
              alt={i === active ? s.alt : ""}
              aria-hidden={i !== active}
              width={1184}
              height={784}
              sizes="(min-width: 80rem) 46rem, (min-width: 64rem) 58vw, 100vw"
              // They load together as the band comes near, so a tap never fades into a blank.
              loading="lazy"
              className="landing-studio-shot absolute inset-0 size-full object-contain"
              data-on={i === active}
            />
          ))}
        </div>
        <div role="radiogroup" aria-label="Sample designs" className="mt-6 flex flex-wrap justify-center gap-2">
          {SAMPLES.map((s, i) => (
            <button
              key={s.src}
              type="button"
              role="radio"
              aria-checked={i === active}
              onClick={() => setActive(i)}
              className={`press inline-flex h-11 items-center gap-2 rounded-full px-3 text-[0.875rem] font-semibold sm:gap-2.5 sm:px-4 sm:text-[0.9375rem] ${
                i === active ? "bg-pick text-pick-ink" : "text-ink shadow-[inset_0_0_0_1px_var(--line)] hover:bg-line/50"
              }`}
            >
              <span aria-hidden="true" className="flex gap-1">
                {s.colors.map((c) => (
                  <span key={c} className="size-3 rounded-full shadow-[0_0_0_1px_oklch(0.6_0_0/0.5)]" style={{ background: c }} />
                ))}
              </span>
              {s.name}
            </button>
          ))}
        </div>
      </div>

      <div className="lg:order-1">
        <h2 id="studio-title" className="voice-display text-[clamp(2.25rem,4.6vw,3.75rem)] text-ink">
          Or design your own jersey
        </h2>
        <p className="mt-4 max-w-[42ch] text-[1.0625rem] leading-relaxed text-ink-2">
          Choose the colors and style, and add your team name and number. The AI studio draws the front and back, and you can send it
          to the shop with your order.
        </p>
        <MemberLink
          href="/design"
          reason="studio"
          className="press mt-8 inline-flex h-12 items-center gap-2 rounded-full bg-ink px-6 text-[1.0625rem] font-semibold text-ground hover:opacity-90"
        >
          Open the AI studio
          <ArrowRight aria-hidden="true" className="size-4" />
        </MemberLink>
      </div>
    </div>
  );
}

import { FlipText } from "@/features/shared/ui/flip-text";

/** A code to show at the counter, on a piece of the scoreboard, with the QR staff scan while it still works. */
export function TicketBoard({ code, qr, live, facts }: { code: string; qr: string | null; live: boolean; facts: { term: string; value: string }[] }) {
  return (
    <section aria-label="Ticket code" className="board rounded-[1.75rem] p-5 text-board-ink sm:p-7">
      <div className={`flex flex-col gap-6 ${live && qr ? "sm:flex-row sm:items-center sm:justify-between" : ""}`}>
        <div className="min-w-0">
          <p className="voice-kicker text-[0.6875rem] text-board-ink-2">{live ? "Show this at the counter" : "Ticket"}</p>
          <div className={`mt-3 ${live ? "" : "opacity-55"}`}>
            <FlipText text={code} label={`Ticket code ${code.split("").join(" ")}`} className="text-[clamp(2.5rem,11vw,4rem)]" />
          </div>
          <dl className="mt-5 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[0.9375rem]">
            {facts.map((f) => (
              <div key={f.term} className="contents">
                <dt className="text-board-ink-2">{f.term}</dt>
                <dd className="tabular">{f.value}</dd>
              </div>
            ))}
          </dl>
        </div>
        {live && qr && (
          <figure className="flex shrink-0 flex-col items-center gap-2 self-center">
            <div className="rounded-2xl bg-card p-3.5 shadow-[0_1px_2px_oklch(0_0_0/0.2)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={qr} alt={`QR code for ticket ${code}`} width={152} height={152} className="block size-[9.5rem] [image-rendering:pixelated]" />
            </div>
            <figcaption className="text-[0.8125rem] text-board-ink-2">Staff scan this</figcaption>
          </figure>
        )}
      </div>
    </section>
  );
}

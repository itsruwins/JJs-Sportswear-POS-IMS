"use client";

import { useState } from "react";
import { FlipText } from "@/features/shared/ui/flip-text";
import { ORDER_STAGES, SAMPLE_ORDER } from "@/features/landing/sample-data";

const WORD_CELLS = Math.max(...ORDER_STAGES.map((s) => s.word.length));

function BoardLabel({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <span className={`voice-kicker block text-[0.6875rem] text-board-ink-2 ${className}`}>{children}</span>;
}

/**
 * How a custom order goes, on a sample order's board: tap a step and the board flips to what the
 * customer would see then. It never moves on its own.
 */
export function OrderBoard() {
  const [stage, setStage] = useState(0);
  const current = ORDER_STAGES[stage];

  return (
    <div className="board relative isolate overflow-hidden rounded-[1.75rem] p-4 pt-6 text-board-ink sm:p-6 sm:pt-7 lg:rounded-[2.25rem] lg:p-8">
      <div className="flex items-center justify-between gap-4 px-1">
        <BoardLabel>Sample order</BoardLabel>
        <span className="voice-label tabular text-[0.8125rem] text-board-ink">{SAMPLE_ORDER.number}</span>
      </div>

      <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:items-end lg:gap-8">
        <div className="min-w-0 lg:order-2">
          <BoardLabel className="mb-2 text-center">Status</BoardLabel>
          <div className="board-well rounded-2xl px-2 py-3 text-center sm:px-3 sm:py-4">
            <FlipText
              text={current.word}
              length={WORD_CELLS}
              align="center"
              label={`Order status: ${current.word}`}
              className="text-[min(8.4vw,2.9rem)] sm:text-[min(7.4vw,3.6rem)] lg:text-[min(4.6vw,4.4rem)]"
            />
          </div>
        </div>

        <div className="flex min-w-0 items-end justify-between gap-4 lg:order-1 lg:block">
          <div className="min-w-0">
            <BoardLabel className="mb-1.5">Team</BoardLabel>
            <p className="voice-display truncate text-[clamp(1.35rem,3.4vw,2rem)] leading-none">{SAMPLE_ORDER.team}</p>
          </div>
          <div className="shrink-0 lg:mt-4">
            <BoardLabel className="mb-1.5 text-right lg:text-left">Ready by</BoardLabel>
            <FlipText text={SAMPLE_ORDER.readyBy} label={`Ready by ${SAMPLE_ORDER.readyBy}`} className="text-[1.625rem] sm:text-[2.25rem]" />
          </div>
        </div>

        <div className="flex min-w-0 items-end justify-between gap-4 lg:order-3 lg:block lg:text-right">
          <div>
            <BoardLabel className="mb-1.5">{SAMPLE_ORDER.pieces} pieces</BoardLabel>
            <ul className="on-board flex gap-1 sm:gap-1.5 lg:justify-end" aria-label="Sizes in this order">
              {SAMPLE_ORDER.sizes.map((s) => (
                <li key={s.size} className="cell flex w-[2.25rem] flex-col items-center rounded-md py-1 sm:w-[2.9rem]">
                  <span className="voice-label text-[0.6875rem] opacity-70">{s.size}</span>
                  <span className="voice-board tabular text-[1.25rem] leading-none">{s.qty}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="shrink-0 lg:mt-4">
            <BoardLabel className="mb-1.5 text-right">Paid</BoardLabel>
            <FlipText
              text={`${current.paid}%`}
              length={4}
              align="end"
              label={`${current.paid} percent paid`}
              className="text-[1.625rem] sm:text-[2.25rem]"
            />
          </div>
        </div>
      </div>

      <div className="mt-6 border-t border-board-line pt-5 lg:mt-8">
        <p id="order-steps" className="px-1 text-[0.9375rem] text-board-ink-2">
          Tap a step to see the order then.
        </p>
        <ol className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6" aria-labelledby="order-steps">
          {ORDER_STAGES.map((s, i) => {
            const state = i < stage ? "done" : i === stage ? "live" : "idle";
            return (
              <li key={s.word}>
                <button
                  type="button"
                  onClick={() => setStage(i)}
                  aria-current={state === "live" ? "step" : undefined}
                  className={`press flex h-12 w-full items-center gap-2.5 whitespace-nowrap rounded-full px-4 text-left text-[0.9375rem] font-semibold text-board-ink ${
                    state === "live" ? "board-well" : "hover:bg-board-deep/70"
                  }`}
                >
                  <span className="lamp shrink-0" data-state={state} aria-hidden="true" />
                  {s.title}
                </button>
              </li>
            );
          })}
        </ol>
        {/* Room for the longest step, so the page doesn't shift as steps change. */}
        <div aria-live="polite" className="mt-4 min-h-[8.75rem] px-1 sm:min-h-[4.75rem]">
          <p className="tabular text-[0.875rem] text-board-ink-2">{current.stamp}</p>
          <p className="mt-1 max-w-[68ch] text-[1.0625rem] leading-relaxed text-board-ink">{current.detail}</p>
        </div>
      </div>
    </div>
  );
}

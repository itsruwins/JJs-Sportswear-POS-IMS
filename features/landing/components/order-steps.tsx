import { PAY_DAYS } from "@/features/shared/orders/model";
import { SHOP } from "@/lib/shop";

// What really happens to an order, in the words of the Terms (features/shared/terms/model.ts).
const STEPS = [
  {
    title: "Send your design",
    text: "Pick one from the shop, make one in the AI studio, or upload your own. Add your sizes, names, and numbers.",
  },
  { title: "The shop approves it", text: "They check it and confirm the price. Until then, you can cancel for free." },
  {
    title: "Pay half to start",
    text: `You have ${PAY_DAYS} days to pay at least 50%, at the shop or online with a receipt. Then they start making it.`,
  },
  { title: "Pick it up", text: `You’re told when it’s ready. Pay the balance at the shop in ${SHOP.city.split(",")[0]}.` },
];

export function OrderSteps() {
  return (
    <ol className="border-t border-line">
      {STEPS.map((s, i) => (
        <li key={s.title} className="grid grid-cols-[2.75rem_minmax(0,1fr)] border-b border-line py-7 sm:grid-cols-[5rem_minmax(0,1fr)] sm:py-8">
          <span aria-hidden="true" className="voice-display tabular text-[2rem] text-accent sm:text-[2.75rem]">
            {i + 1}
          </span>
          <div>
            <h3 className="voice-display text-[2rem] text-ink sm:text-[2.75rem]">{s.title}</h3>
            <p className="mt-2.5 max-w-[48ch] text-[1.0625rem] leading-relaxed text-ink-2">{s.text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

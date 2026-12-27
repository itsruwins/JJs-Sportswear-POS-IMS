// The sample order on the landing page's board. It's made up, and labeled as a sample where it shows.

export type OrderStage = {
  word: string; // what the board's status cards show
  paid: number; // percent of the total paid so far
  stamp: string; // from order_status_history.created_at
  title: string;
  detail: string;
};

export const SAMPLE_ORDER = {
  number: "JJ-0417",
  team: "MAYON BLAZERS",
  readyBy: "OCT 07",
  pieces: 15,
  sizes: [
    { size: "S", qty: 2 },
    { size: "M", qty: 5 },
    { size: "L", qty: 4 },
    { size: "XL", qty: 3 },
    { size: "2XL", qty: 1 },
  ],
};

export const ORDER_STAGES: OrderStage[] = [
  {
    word: "PENDING",
    paid: 0,
    stamp: "Oct 02 · 09:14",
    title: "Design",
    detail:
      "Describe it to the AI studio, upload your own artwork, or work it out with the shop. List each garment’s color, size, and quantity.",
  },
  {
    word: "ACCEPTED",
    paid: 0,
    stamp: "Oct 02 · 11:30",
    title: "Review",
    detail:
      "Staff check fabric, ink, and blanks, then accept the order with a final price. If they can’t take it on, they tell you why.",
  },
  {
    word: "50% PAID",
    paid: 50,
    stamp: "Oct 02 · 14:40",
    title: "Down payment",
    detail:
      "Pay at least half by GCash, with the reference number and a screenshot, or in cash at the shop. Production starts once staff verify it.",
  },
  {
    word: "IN PROGRESS",
    paid: 50,
    stamp: "Oct 04 · 08:05",
    title: "Production",
    detail: "Printed, cut, and sewn. Every piece is inspected, and misprints are reprinted before anything gets packed.",
  },
  {
    word: "READY",
    paid: 50,
    stamp: "Oct 07 · 16:20",
    title: "Ready",
    detail: "You’re notified with a photo of the finished kit. The balance is due at pickup.",
  },
  {
    word: "COMPLETED",
    paid: 100,
    stamp: "Oct 08 · 10:00",
    title: "Pickup",
    detail: "Collect at the shop, settle the balance, and the order closes.",
  },
];

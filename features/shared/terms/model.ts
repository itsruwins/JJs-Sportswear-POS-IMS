// The shop's Terms: what they say, and which version it is. No database here.
//
// Changing what the Terms mean? Set TERMS_VERSION to that day's date: every customer is asked to
// agree again the next time they open their account. A fixed typo doesn't need a new version.

import { SHOP } from "@/lib/shop";
import { PAY_DAYS } from "@/features/shared/orders/model";

export const TERMS_VERSION = "2026-12-28";
export const TERMS_PATH = "/terms";

/**
 * Days to pick up a finished order, and to report a problem with one. The pickup reminders count
 * to the same day (supabase/migrations/20261107000000_pickup_reminders.sql).
 */
const PICKUP_DAYS = 30;
const PROBLEM_DAYS = 7;

/** The rules that cost money when missed, first. */
export const TERMS_SUMMARY: { title: string; text: string }[] = [
  {
    title: `Pay at least 50% within ${PAY_DAYS} days`,
    text: "The time starts when the shop approves your order. If nothing is paid by then, the order is cancelled.",
  },
  {
    title: "The down payment isn’t refundable",
    text: "You get it back only if the shop cancels the order or can’t finish it.",
  },
  {
    title: "No cancelling after approval",
    text: "You can cancel for free until the shop approves the order.",
  },
  {
    title: `Pick up within ${PICKUP_DAYS} days`,
    text: `Orders are picked up at the shop, where you pay the balance. After ${PICKUP_DAYS} days an unclaimed order is voided, with no refund.`,
  },
  {
    title: `Report problems within ${PROBLEM_DAYS} days`,
    text: "If something is damaged or isn’t what you ordered, tell the shop. The days count from pickup.",
  },
];

export const TERMS_SECTIONS: { title: string; items: string[] }[] = [
  {
    title: "Your account",
    items: [
      `These Terms are between you and ${SHOP.name} (“the shop”). By creating an account or placing an order, you agree to them.`,
      "Use your real name and an email you can open. The shop sends codes and order updates to that email.",
      "One email works for one account. Keep your password to yourself; orders placed from your account are treated as yours.",
      "If you’re under 18, ask a parent or guardian to agree to these Terms and order for you.",
    ],
  },
  {
    title: "Ordering and approval",
    items: [
      "Checking out or sending a custom request asks the shop to make your order. It isn’t confirmed until the shop approves it.",
      "The shop may reject an order, for example when items or materials aren’t available. You’ll be told why, and you owe nothing.",
      "Check sizes, colors, names, numbers, and spelling before you send the order. The shop makes what you approved.",
      "You can cancel for free until the shop approves the order. After that you can’t cancel it, because the shop starts preparing it.",
    ],
  },
  {
    title: "Down payment",
    items: [
      `Once your order is approved, you have ${PAY_DAYS} days to pay at least 50% of the total. The exact date and time are on the order.`,
      "Pay at the shop, or send an e-payment to the shop’s QR code and upload the receipt. An online payment counts only after the shop checks it and the money has arrived.",
      "The time stops while the shop is checking a receipt.",
      "If nothing is paid in time, the order is cancelled by itself.",
      "If you paid less than 50% and the time runs out, the shop may give you more time or cancel the order. If it cancels, what you paid is refunded at the shop.",
      "Production starts only after at least 50% is paid.",
    ],
  },
  {
    title: "Refunds",
    items: [
      "The down payment isn’t refundable if you change your mind.",
      "If the shop cancels your order or can’t finish it, the shop gives back everything you paid.",
      "Refunds are given at the shop. Bring your order number and a valid ID.",
    ],
  },
  {
    title: "Pickup and balance",
    items: [
      `Orders are for pickup only, at ${[SHOP.address, SHOP.city].filter(Boolean).join(", ")}. The shop doesn’t deliver.`,
      "The balance is paid at pickup, before you take the order.",
      "You’ll be told when your order is ready. Check it at the shop before you leave.",
      `If you don’t pick up your order within ${PICKUP_DAYS} days after it’s ready, the shop will remind you, then void it. What you paid isn’t refunded.`,
    ],
  },
  {
    title: "Damaged or wrong items",
    items: [
      `Tell the shop within ${PROBLEM_DAYS} days of pickup if an item is defective or doesn’t match your order. Bring the item, or send photos in the chat.`,
      "The shop will repair it, replace it, or refund it.",
      "This doesn’t cover a change of mind, a size you chose that doesn’t fit, details you approved, or damage from use or washing.",
      "Printed colors can look slightly different from what you see on a screen.",
      "Nothing here takes away your rights under Philippine consumer law.",
    ],
  },
  {
    title: "Your designs",
    items: [
      "Only send logos, names, and pictures you’re allowed to use. You’re responsible for them.",
      "The shop may turn down designs that are offensive or that copy someone else’s work without permission.",
      "The AI studio makes a preview. The finished item can look a little different.",
    ],
  },
  {
    title: "Your information",
    items: [
      "The shop keeps your name, username, email, phone number, orders, payment receipts, designs, and messages. It uses them to run your orders and your account.",
      "The site relies on outside services for storage, email, AI designs, and reading payment receipts. They handle your information only for that. The shop doesn’t sell it.",
      `To see, correct, or delete your information, contact the shop at ${SHOP.email} or ${SHOP.phone}. Records of paid orders may be kept as the law requires.`,
    ],
  },
  {
    title: "Changes to these Terms",
    items: [
      "If these Terms change, you’ll be asked to agree to the new ones before you order again. Orders already approved keep the Terms you agreed to.",
      "The laws of the Philippines apply to these Terms.",
    ],
  },
];

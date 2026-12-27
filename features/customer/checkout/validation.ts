// What checkout asks for: a number the shop can call and, for designs, optional team details.
// Safe for client components.

import { checkPhone } from "@/features/customer/account/validation";
import { ROSTER_MAX, TEAM_NAME_MAX } from "@/features/shared/tickets/model";

export type CheckoutDetails = { phone: string; team: string; neededBy: string; roster: string };
export type CheckoutErrors = Partial<Record<keyof CheckoutDetails, string>>;

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function cleanDetails(raw: Partial<Record<keyof CheckoutDetails, unknown>> | null | undefined): CheckoutDetails {
  return { phone: text(raw?.phone).replace(/\s+/g, " "), team: text(raw?.team), neededBy: text(raw?.neededBy), roster: text(raw?.roster) };
}

export function checkDetails(d: CheckoutDetails): CheckoutErrors {
  const e: CheckoutErrors = {};
  const phone = d.phone ? checkPhone(d.phone) : "Enter a number the shop can call about this order.";
  if (phone) e.phone = phone;
  if (d.team.length > TEAM_NAME_MAX) e.team = `Keep the team name to ${TEAM_NAME_MAX} characters.`;
  if (d.roster.length > ROSTER_MAX) e.roster = `Keep the names and numbers to ${ROSTER_MAX} characters.`;
  if (d.neededBy && !/^\d{4}-\d{2}-\d{2}$/.test(d.neededBy)) e.neededBy = "Pick the date from the calendar.";
  return e;
}

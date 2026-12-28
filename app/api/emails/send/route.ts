import { sendOrderEmails } from "@/features/shared/email/send";

export const maxDuration = 60;

/**
 * Called once a minute by the database while order emails are waiting (the order-emails job). It
 * takes nothing and tells nothing: calling it only sends what was already going out.
 */
export async function POST() {
  await sendOrderEmails();
  return Response.json({ ok: true });
}

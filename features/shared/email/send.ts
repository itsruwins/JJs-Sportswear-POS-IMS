import "server-only";
import { after } from "next/server";
import nodemailer from "nodemailer";
import { orderEmail } from "@/features/shared/email/template";
import { createSecretClient } from "@/lib/supabase/secret";
import { SHOP } from "@/lib/shop";

// Order emails wait in the email_outbox table (20261104000000_verified_accounts.sql) and leave
// through the shop's Gmail. Supabase sends the codes itself; its mail settings can't send these.

const SITE_URL = (process.env.SITE_URL || "https://jjsportswear.vercel.app").replace(/\/$/, "");
const AT_ONCE = 20;

type Waiting = { id: string; email: string; first_name: string | null; title: string; message: string; path: string };
type MailError = { code?: string; responseCode?: number; message?: string };

/** Sends what's waiting. Safe to run from several places at once: the database gives each email to one of them. */
export async function sendOrderEmails() {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, "");
  const supabase = createSecretClient();
  // Nothing is taken from the list, so it all still sends once the keys are in.
  if (!user || !pass || !supabase) return console.warn("Order emails are off: set GMAIL_USER, GMAIL_APP_PASSWORD and SUPABASE_SECRET_KEY.");

  const { data, error } = await supabase.rpc("claim_order_emails", { p_limit: AT_ONCE });
  // PGRST202: the database update that adds the list hasn't run.
  if (error) return error.code === "PGRST202" ? undefined : console.error("Order emails:", error.message);
  const waiting = (data ?? []) as Waiting[];
  if (waiting.length === 0) return;

  const mail = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user, pass },
    pool: true,
    maxConnections: 1,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  const finish = async (id: string, outcome: "sent" | "retry" | "failed", why?: string) => {
    const { error } = await supabase.rpc("finish_order_email", { p_id: id, p_outcome: outcome, p_error: why ?? null });
    if (error) console.error("Order emails:", error.message);
  };

  // Set once Gmail can't be reached or refuses the login: the rest would fail the same way.
  let down: string | null = null;
  try {
    for (const e of waiting) {
      if (down) {
        await finish(e.id, "retry", down);
        continue;
      }
      try {
        await mail.sendMail({
          from: { name: SHOP.name, address: user },
          to: e.email,
          // The same on every try, so a mail app can drop a second copy.
          messageId: `<${e.id}@${new URL(SITE_URL).hostname}>`,
          ...orderEmail({ firstName: e.first_name, title: e.title, message: e.message, url: SITE_URL + e.path }),
        });
        await finish(e.id, "sent");
      } catch (err) {
        const { code, responseCode = 0, message = "Unknown error" } = err as MailError;
        // EENVELOPE with a 5xx: Gmail won't deliver to this address, now or later. The daily limit
        // answers the same way, but clears by itself.
        const hopeless = code === "EENVELOPE" && responseCode >= 500 && !/limit|quota|5\.4\.5/i.test(message);
        await finish(e.id, hopeless ? "failed" : "retry", message);
        if (!hopeless) down = message;
        console.error(`Order email ${e.id}:`, message);
      }
    }
  } finally {
    mail.close();
  }
}

/** Sends right after the current action answers, so staff don't wait for Gmail. What fails is tried again by the once-a-minute job. */
export function sendOrderEmailsSoon() {
  after(() => sendOrderEmails().catch((e) => console.error("Order emails:", e)));
}

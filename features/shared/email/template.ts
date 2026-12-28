// What an order email looks like. Tables and inline styles, because mail apps ignore the rest.

import { SHOP } from "@/lib/shop";

export type OrderEmail = { firstName: string | null; title: string; message: string; url: string };

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function orderEmail({ firstName, title, message, url }: OrderEmail) {
  const hello = firstName ? `Hi ${firstName},` : "Hi,";
  const where = [SHOP.address, SHOP.city].filter(Boolean).join(", ");
  const contact = `Questions? Reply to this email or call ${SHOP.phone}.`;
  const why = "You get this because you have an order with the shop.";
  const font = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

  return {
    subject: title,
    text: [hello, "", message, "", `See your order: ${url}`, "", contact, "", SHOP.name, where, SHOP.hours ?? "", "", why].join("\n"),
    html: `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(title)}</title></head>
<body style="margin:0;padding:0;background:#f3f0ec">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f0ec">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:#27221f;padding:18px 28px;${font};font-size:15px;font-weight:700;color:#ffffff">${escape(SHOP.name)}</td></tr>
<tr><td style="padding:28px;${font};color:#1d1916">
<h1 style="margin:0 0 16px;font-size:24px;line-height:1.25">${escape(title)}</h1>
<p style="margin:0 0 8px;font-size:16px;line-height:1.55">${escape(hello)}</p>
<p style="margin:0 0 24px;font-size:16px;line-height:1.55">${escape(message)}</p>
<a href="${escape(url)}" style="display:inline-block;background:#b8420f;color:#ffffff;text-decoration:none;font-size:16px;font-weight:600;padding:13px 24px;border-radius:999px">See your order</a>
<p style="margin:28px 0 0;font-size:14px;line-height:1.55;color:#5c544e">${escape(contact).replace(SHOP.phone ?? "", (n) => n.replace(/ /g, "&nbsp;"))}</p>
</td></tr>
<tr><td style="padding:18px 28px;border-top:1px solid #e4ded7;${font};font-size:13px;line-height:1.55;color:#5c544e">${escape(where)}<br>${escape(SHOP.hours ?? "")}<br>${escape(why)}</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`,
  };
}

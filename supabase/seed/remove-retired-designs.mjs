// Deletes customers' saved AI designs with a garment or sport the studio no longer offers:
// Polo, Jacket, Hoodie, Volleyball, Football. Their pictures go too, and any logo only they used.
//
// A design attached to a custom order is kept: the shop needs the picture to make the order.
//
// Run it AFTER the new site is live (the old one can still make these), from the project folder:
//   node supabase/seed/remove-retired-designs.mjs            shows what it would delete
//   node supabase/seed/remove-retired-designs.mjs --delete   deletes, after you type DELETE
// Deleting can't be undone. Needs SUPABASE_SECRET_KEY in .env.local. Safe to run again.

import { createClient } from "@supabase/supabase-js";
import { ask } from "./owner-session.mjs";

const GARMENTS = ["Polo", "Jacket", "Hoodie"];
const SPORTS = ["Volleyball", "Football"];
const PAGE = 500;
const CHUNK = 100;

process.loadEnvFile(".env.local");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) throw new Error("Run this from the project folder: .env.local needs the Supabase URL and SUPABASE_SECRET_KEY.");
const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const must = ({ data, error }, doing) => {
  if (error) throw new Error(`${doing} failed: ${error.message}. Run this again to finish.`);
  return data;
};

/** Every row, a page at a time (Supabase answers with 1,000 at most). */
async function all(query, doing) {
  const rows = [];
  for (;;) {
    const page = must(await query().order("id").range(rows.length, rows.length + PAGE - 1), doing);
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}
const chunks = (list) => Array.from({ length: Math.ceil(list.length / CHUNK) }, (_, i) => list.slice(i * CHUNK, (i + 1) * CHUNK));
const isPath = (p) => typeof p === "string" && p !== "" && !/^https?:\/\//.test(p);

const designs = await all(() => supabase.from("ai_designs").select("id, customer_id, generated_image_url, details"), "Reading the designs");
const orders = await all(() => supabase.from("custom_orders").select("id, ai_design_id").not("ai_design_id", "is", null), "Reading the orders");
const ordered = new Set(orders.map((o) => o.ai_design_id));

const retired = designs.filter((d) => GARMENTS.includes(d.details?.garment) || SPORTS.includes(d.details?.sport));
const going = retired.filter((d) => !ordered.has(d.id));

console.log(`\n${designs.length} saved designs in all.`);
for (const [field, names] of [["garment", GARMENTS], ["sport", SPORTS]]) {
  for (const name of names) console.log(`  ${name}: ${retired.filter((d) => d.details[field] === name).length}`);
}
console.log(`Kept, because they're part of an order: ${retired.length - going.length}`);
console.log(`To delete: ${going.length}, from ${new Set(going.map((d) => d.customer_id)).size} customers.`);

if (going.length === 0) {
  console.log("\nNothing to delete.");
} else if (!process.argv.includes("--delete")) {
  console.log("\nNothing was changed. To delete them, run this again with --delete at the end.");
} else if ((await ask("\nThis can't be undone. Type DELETE to go ahead: ")) !== "DELETE") {
  console.log("Stopped. Nothing was changed.");
} else {
  // Someone may have ordered one while this waited for an answer.
  const now = new Set((await all(() => supabase.from("custom_orders").select("id, ai_design_id").not("ai_design_id", "is", null), "Reading the orders")).map((o) => o.ai_design_id));
  const last = going.filter((d) => !now.has(d.id));
  const gone = new Set(last.map((d) => d.id));
  // A picture or logo that a design being kept still uses stays.
  const inUse = new Set(designs.filter((d) => !gone.has(d.id)).flatMap((d) => [d.generated_image_url, d.details?.logoPath]));
  const files = [...new Set(last.flatMap((d) => [d.generated_image_url, d.details?.logoPath]))].filter((p) => isPath(p) && !inUse.has(p));

  // Pictures first: if this stops halfway, the designs are still listed and a second run finishes.
  for (const part of chunks(files)) must(await supabase.storage.from("ai-designs").remove(part), "Deleting pictures");
  for (const part of chunks([...gone])) must(await supabase.from("ai_designs").delete().in("id", part), "Deleting designs");
  console.log(`Deleted ${gone.size} designs and ${files.length} pictures and logos.`);
}

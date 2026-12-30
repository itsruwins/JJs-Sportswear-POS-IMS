# J&J Crafts & Sportswear — POS and Inventory Management System

**Design it. Track it. Wear it.**

A web-based point-of-sale and inventory management system for **J&J Crafts & Sportswear**, a custom-printing and sportswear shop in Legazpi City, Albay. It replaces logbook order tracking and manual stock checks with one system that serves both sides of the counter:

- **Customers** browse products with live size, color and stock availability, design custom kits with AI, place and pay for custom orders, follow each order through production, and chat with the shop.
- **Staff and the owner** ring up counter sales, manage products and stock, verify payments, run custom orders from request to pickup, and read sales and inventory reports.

> Capstone project, CCDI Legazpi, 2026.

---

## Contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Database setup](#database-setup)
- [Scripts](#scripts)
- [Project structure](#project-structure)
- [Roles and access](#roles-and-access)
- [Scope](#scope)

---

## Features

### For customers

| Area | What it does |
| --- | --- |
| **Shop** | Catalog of ready-made products and made-to-order designs, with sizes, colors and stock that update live. |
| **Cart and tickets** | Ready-made items and designs go into a cart saved to the account. Checking out sends the order to the shop; once the owner approves it, the customer gets a **ticket**: a short code (like `JJ-4K7Q`) and a QR code. They then have 5 days to pay at least half, at the shop or online by sending a receipt; an unpaid order is cancelled by itself and its items go back to the cart. Staff scan the ticket to take the payment or hand the order over. |
| **AI design studio** | Describe a jersey in plain words and get a design on a garment blank (FLUX.2 by Black Forest Labs). Saved designs can be attached to a custom order. |
| **Custom orders** | Request team kits with sizes, names and numbers; pay at least half within 5 days, online or at the shop, and the balance at pickup; follow each status change and production step (printing, cutting, sewing, inspection, packing). |
| **Chat** | Message the shop, photos included. |
| **Account** | Sign up with a username and an email confirmed by a 6-digit code, log in with either, edit details and photo, change email or password, reset a forgotten password by email. |

### For staff and the owner (`/admin`)

| Area | What it does |
| --- | --- |
| **Log in** | Owner and staff log in with only a password, at least 12 characters and used by no one else on the team. The first time, they log in with their username and choose it. 5 wrong tries lock that device (or, if it never logged in to the admin before, that internet connection) for 15 minutes; logging in with a username still works. The admin logs out after an hour without activity. Staff who forget get a one-time code from the owner (**Staff → Reset password**); the owner gets one by email, once they add one under **Password and email**. |
| **Point of sale** | Ring up sales by size and color. Take cash, e-payments (GCash, Maya, banks) or a split, with change worked out. Load customer tickets by code or QR scan. |
| **Receipt scanning** | Photograph an e-payment receipt and Google Gemini reads the reference number, amount and date. The cashier checks the result; duplicate references and amount mismatches are blocked unless the owner overrides with a reason. |
| **Sales** | Receipts, reprints (A4 and thermal) and voids. |
| **Products** | Products with variants (size, color, SKU, price), tags, photos and archive. |
| **Stock** | Restock, recount and record damage or returns. Every change is logged with the count before and after; each variant has its own low-stock threshold and alerts. |
| **History** | Full log of stock movements, filterable by date range. |
| **Orders** | Approve or reject checked-out orders (the owner only; approving sets ready-made stock aside). For custom requests: accept with a price breakdown and the reason for it (the customer sees both, and is told if the price changes before production), or decline with a reason; give a customer more time to pay (1, 3 or 5 days), change a checked-out order's items, move orders through production, and post a photo of the finished kit. |
| **Payments** | Check the receipts customers send and record the amount that arrived, or reject them; manage the shop's e-payment accounts and QR codes. |
| **Reports** | Sales and inventory reports with charts, printable and exportable to CSV. |
| **Staff** | Manage accounts and roles. |
| **Notifications** | In-app bell and live refresh when orders, payments or stock change. |

The interface works on phones, tablets and desktops, and supports light and dark themes.

---

## Tech stack

- **Framework:** [Next.js 16](https://nextjs.org) (App Router) with React 19 and TypeScript
- **Styling:** Tailwind CSS 4
- **Backend:** [Supabase](https://supabase.com): Auth, Postgres with Row Level Security, Storage and Realtime
- **AI:** FLUX.2 by Black Forest Labs (design studio) and Google Gemini (receipt reading); both optional
- **Other libraries:** `lucide-react` (icons), `qrcode` and `jsqr` (ticket QR codes)

---

## Getting started

### Prerequisites

- Node.js 20.9 or newer
- npm
- A [Supabase](https://supabase.com) project (the free tier is enough)

### Install and run

```bash
git clone https://github.com/itsruwins/JJs-Sportswear-POS-IMS.git
cd JJs-Sportswear-POS-IMS
npm install
```

Create `.env.local` in the project root (see [Environment variables](#environment-variables)), set up the database (see [Database setup](#database-setup)), then start the dev server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Environment variables

Create a `.env.local` file in the project root. `.env*` files are git-ignored, so never commit your keys.

```env
# Required: Supabase (Project Settings → API)
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key

# Username log in for verified accounts, and order emails (Project Settings → API Keys → Secret keys)
SUPABASE_SECRET_KEY=

# Order emails, through the shop's Gmail (an app password, not the Gmail's own password)
GMAIL_USER=
GMAIL_APP_PASSWORD=
# SITE_URL=http://localhost:3000   # where the emails' buttons go; defaults to the live site

# Optional: AI design studio (Black Forest Labs)
BFL_API_KEY=
# BFL_MODEL=flux-2-pro

# Optional: e-payment receipt scanning at the POS (Google Gemini)
GEMINI_API_KEY=
# GEMINI_MODEL=gemini-3.8-flash
# GEMINI_FALLBACK_MODEL=gemini-3.5-flash-lite   # set to "none" to turn the fallback off
```

| Variable | Required | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Your Supabase project URL. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes | Your Supabase publishable (anon) key. |
| `SUPABASE_SECRET_KEY` | Yes | Finds the account behind a username or a staff password when someone logs in, resets staff passwords, and reads the order emails to send. Without it, owner and staff can't choose the password the admin asks for, so nobody gets in. It skips every access rule, so it stays on the server: never give it a `NEXT_PUBLIC_` name. |
| `GMAIL_USER` | For order emails | The Gmail address that sends them. |
| `GMAIL_APP_PASSWORD` | For order emails | An app password for that Gmail (Google Account → Security → App passwords). Changing the Gmail's password cancels it. |
| `SITE_URL` | No | Where the emails' buttons go. Defaults to the live site. |
| `BFL_API_KEY` | No | Turns on the AI design studio. Without it the studio shows as not connected. |
| `BFL_MODEL` | No | FLUX endpoint. Defaults to `flux-2-pro`. |
| `GEMINI_API_KEY` | No | Turns on receipt scanning at the POS. Without it cashiers type the reference and amount by hand. |
| `GEMINI_MODEL` | No | Main receipt reader. Defaults to `gemini-3.8-flash`. |
| `GEMINI_FALLBACK_MODEL` | No | Model tried when the main one is busy or slow. Defaults to `gemini-3.5-flash-lite`; `none` turns it off. |

The secret, Gmail and AI keys are only read on the server and never reach the browser.

---

## Database setup

The full schema (tables, RLS policies, RPC functions, storage buckets and realtime) is in [`supabase/migrations`](supabase/migrations).

1. **Turn off email confirmation.** In Supabase, go to **Authentication → Sign In / Providers → Email** and turn off **Confirm email**. Accounts start with a placeholder email made from the username; the customer then verifies their own with a code.
   - Keep **Secure email change** off too. Otherwise Supabase also sends a code to the placeholder, which nobody can open.
   - Set **Email OTP length** to 6 and **Email OTP expiration** to 600 seconds.
   - Set up custom SMTP (**Authentication → Emails → SMTP Settings**), and paste [`supabase/templates`](supabase/templates) into the **Change email address** and **Reset password** templates.
2. **Run the migrations in order.** Either paste each file from `supabase/migrations/` into the Supabase **SQL Editor** in filename order (oldest first), or use the [Supabase CLI](https://supabase.com/docs/guides/cli):
   ```bash
   supabase link --project-ref <your-project-ref>
   supabase db push
   ```
3. **Create the first owner.** Sign up in the app, then run this once in the SQL Editor:
   ```sql
   update public.profiles set role = 'owner' where username = '<your-username>';
   ```
   After that, the owner assigns staff and owner roles from **Admin → Staff**.

Payment deadlines run as a scheduled job (`order-deadlines`, every 5 minutes) that `20261102000000_order_deadlines.sql` creates with Supabase's `pg_cron` extension. Another (`pickup-reminders`, every day at 9 AM Manila time) reminds customers 15 and 25 days after an order is ready that they have 30 days to pick it up. A third (`unclaimed-orders`, same time) tells the owner once the 30 days are over. Neither voids anything; the owner decides.

[`supabase/launch`](supabase/launch) holds files to run by hand on the day a release goes live, after the new site is up. They are kept out of `migrations` so they can't run early with the others.

Order emails wait in the `email_outbox` table. The app sends them as soon as staff act on an order; on the live site a job (`order-emails`, once a minute, from the launch files) also sends reminders and anything that failed. To send what's waiting on your own computer:

```bash
curl -X POST http://localhost:3000/api/emails/send
```

### Seed and maintenance scripts

These are in [`supabase/seed`](supabase/seed). Most Node scripts sign in as the owner (they ask for the username, or the email if one was added, and the password in the terminal) and do nothing until you confirm.

| File | What it does |
| --- | --- |
| `load-designs.mjs` | Loads the shop's made-to-order jersey designs from `designs.json` and `design-photos/`. Safe to run again; it only adds what's missing. Run with `node supabase/seed/load-designs.mjs`. |
| `wipe-all-data.sql` | Deletes all products, sales, orders, payments, chats and stock history, keeping accounts. Run in the SQL Editor. **Cannot be undone.** |
| `remove-test-orders.sql` | Removes the orders a test account checked out, with their tickets, approved orders, sales, payments and notifications, and puts the stock back. Run in the SQL Editor. Reports only, until you switch it to delete. |
| `remove-retired-designs.mjs` | Deletes customers' saved AI designs for what the studio no longer offers (Polo, Jacket, Hoodie, Volleyball, Football), with their pictures. Keeps any that's part of an order. Needs `SUPABASE_SECRET_KEY` instead of the owner's log in. Run with `node supabase/seed/remove-retired-designs.mjs`; it only reports until you add `--delete`. **Cannot be undone.** |
| `empty-storage.mjs` | Empties the uploaded-file buckets to go with the wipe. Run with `node supabase/seed/empty-storage.mjs`. |

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Build for production |
| `npm run start` | Serve the production build |
| `npm run lint` | Run ESLint |

---

## Project structure

The code is organized by feature. Each feature folder holds its own components, server actions, data reads and rules.

```
app/                     Routes only (pages, layouts, route handlers)
  (customer)/            Shop, cart, design studio, orders, chat, account
  admin/                 POS, sales, products, stock, history, orders, payments, reports, staff, chat
features/
  admin/<feature>/       Admin-only features (shell/ = dock, top bar, nav, session)
  customer/<feature>/    Customer-only features
  landing/               The public home page
  shared/                Used by both sides: ui, auth, catalog, chat, email, orders, payments, photos, terms, tickets
lib/                     App-wide plumbing: Supabase clients, theme, paths, shop details
supabase/
  migrations/            Database schema, in order
  launch/                Run by hand on release day
  templates/             Email texts to paste into Supabase
  seed/                  Seed and maintenance scripts
public/                  Brand assets, garment blanks, landing images
docs/                    Feature plans and project documents
proxy.ts                 Refreshes the Supabase session and guards /admin and customer pages
```

Inside a feature folder:

| File | Role |
| --- | --- |
| `components/` | React components |
| `actions.ts` | Server actions (`"use server"`) |
| `data.ts` | Supabase reads and the types they return |
| `model.ts` | Pure types, constants and rules |
| `validation.ts` | Form input checks |

`features/admin` and `features/customer` never import each other; anything both need goes in `features/shared`. See [`CLAUDE.md`](CLAUDE.md) for the full rules.

Shop details printed on receipts and shown to customers (name, address, hours, contact) are in [`lib/shop.ts`](lib/shop.ts).

---

## Roles and access

| Role | Access |
| --- | --- |
| **Customer** | Shop, cart, design studio, custom orders, payments, chat, account |
| **Staff** | POS, sales, product and stock lookup, custom orders (view), payment checks |
| **Owner** | Everything staff can do, plus products, stock changes, order management, chat, reports and staff accounts |

Access is checked on the server in each layout and enforced in the database through Row Level Security.

---

## Scope

Built for J&J Crafts & Sportswear only. RFID, IoT, automatic supplier ordering, SMS notifications, accounting and payroll are out of scope.

Receipts printed by the POS are not BIR-accredited official receipts.

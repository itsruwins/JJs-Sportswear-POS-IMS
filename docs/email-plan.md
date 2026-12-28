# Email verification plan (Gmail SMTP)

Status: **built 2026-12-28, waiting for the shop's test.** Covers revisions #5 (verification) and #6 (Terms). Replaces the Brevo and httpSMS plans (2026-12-28).

## What customers get

- Sign up with a username, password and email, agree to the Terms, then enter a 6-digit code sent by email.
- Log in with username or email. Forgot password uses an emailed code.
- One email works for one account.
- Existing customers add and verify an email and agree to the Terms before using their account. Owner and staff skip it.
- Emails: approved, 2 days left, 1 day left, cancelled, rejected, payment checked, ready for pickup. The bell in the app stays as it is.

## How it sends

Both use the shop's Gmail through Google's own server, so customers see the real address. No domain, no phone, no email company.

- **Codes** (sign-up, forgot password): Supabase Auth, through the custom SMTP set on 2026-12-28.
- **Order emails:** Supabase's SMTP sends Auth emails only, so our app sends these with the same Gmail. They wait in a database list, are retried if sending fails, and are dropped after 12 hours so nobody gets old news. If the server stops in the middle of a send, that one email could arrive twice. Deadline reminders come from the job that already runs every 5 minutes; from release day a second job asks the live site once a minute to send what's waiting.

## Limits and risks

- Gmail allows about 500 emails a day on a personal account. Supabase sends at most 30 codes an hour until that setting is raised.
- Supabase warns that Gmail is meant for personal mail. Google may pause sending if it looks automated, and codes stop with it. A sender with its own domain is the fix if that happens; only settings would change.
- Changing the Gmail's password cancels its app passwords. Sending stops until new ones are entered.
- No manual backup when a code doesn't arrive (the user's choice). The screen says to check spam and try again.

## Supabase settings, shared with the live site

- **Confirm email: stays OFF.** Live sign-ups use placeholder addresses that can't receive mail. Turning it on would stop new customers signing up.
- **Secure email change: OFF.** Otherwise Supabase also asks for a code from the old placeholder address, which nobody can open. The app asks for the password before an email is changed.
- Code length 6, good for 10 minutes.
- The email templates change to show a code instead of a link (text supplied with the build).

## Keys, added by the user, never in chat or GitHub

- A second Gmail app password for the order emails.
- The Supabase secret key, used only on the server so a username can still log in once the account's email is real.
- Both go in `.env.local` for testing, then in Vercel before release.

## Order of work

1. Sign-up code, log in by email, change email, forgot password.
2. Existing customers: the verify-and-agree screen.
3. Order emails.
4. Terms: a draft for the owner to approve, short summary first.

## Decided earlier, still true

- Unverified customers can't use anything in their account.
- Partly paid, then cancelled: refunded at the shop. Defects or wrong items: 7 days from pickup.
- Terms in English, short summary first. One release after all seven revisions.

# Deploy order

Follow this order. Two steps are irreversible-ish (RLS, key rotation), so they come
last. "Owner" is the person who does it; "Status" is filled in by that person.

| # | Step | Owner | Status |
| --- | --- | --- | --- |
| 1 | Set the environment variables (Vercel → Settings → Environment Variables). See the table below. | Michael / Norman | ☐ |
| 2 | Apply `supabase/migrations/20261211120000_cs01_orders.sql`. | Michael / Norman | ☐ |
| 3 | Deploy the Phase 1A–1C code (`git push` on `main`, or promote the preview). | Michael / Norman | ☐ |
| 4 | Configure the Stripe webhook endpoint (`/api/stripe-webhook`, four events) and copy its signing secret into `STRIPE_WEBHOOK_SECRET`. | Michael / Norman | ☐ |
| 5 | Make the Supabase Auth settings: email OTP template with `{{ .Token }}`, SMTP through Resend, Site URL and redirect URLs. See `docs/BACKEND_CHANGES.md` §1. | Michael / Norman | ☐ |
| 6 | Smoke test: sign in to `/client` with a real address, start a test-mode checkout, confirm the order flips to `paid`, then open `/admin` with an address on `ADMIN_EMAILS` and with one that is not. | Michael / Norman | ☐ |
| 7 | Apply `supabase/migrations/20261211140000_rls_lockdown.sql`. | Michael / Norman | ☐ |
| 8 | Rotate the leaked keys (Companies House key, admin password, anything else found in git history) and re-run the greps in `docs/SECURITY.md`. | Michael / Norman | ☐ |

## Step 1: environment variables

| Name | Where | Why |
| --- | --- | --- |
| `SUPABASE_URL` | Vercel | Server client |
| `SUPABASE_SERVICE_ROLE_KEY` | Vercel | Server client (never in the browser) |
| `COMPANIES_HOUSE_API_KEY` | Vercel | `/api/ch`, `/api/start-filing` |
| `STRIPE_SECRET_KEY` | Vercel | Checkout Sessions |
| `STRIPE_WEBHOOK_SECRET` | Vercel | Webhook signature |
| `ADMIN_EMAILS` | Vercel | Comma-separated list of accounts allowed into `/admin` |
| `SITE_URL` | Vercel | Optional; Checkout return URLs |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `ADMIN_EMAIL` | Vercel | `api/company-inquiry.js` |
| `VITE_SUPABASE_URL` | Vercel | Build-time, public |
| `VITE_SUPABASE_ANON_KEY` | Vercel | Build-time, public (publishable by design) |

If `ADMIN_EMAILS` is missing, `/api/admin-rest` answers 503 and the admin area refuses
every account. That is the intended failure mode.

## Why RLS comes after the deploy

`20261211140000_rls_lockdown.sql` turns on Row Level Security with no policies. Any code
that still queries PostgREST from the browser will start returning empty results instead
of rows. Phases 1A–1B moved those queries behind the API, so applying this migration
after the deploy is what makes it safe. If a page breaks after step 7, the fix is a
missing server route, not a policy.

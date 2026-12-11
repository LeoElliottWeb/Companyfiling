# Backend changes required

This file lists every change that has to be made **outside this repository** (Supabase
project, Vercel project, Stripe dashboard) for the code here to work. It is written for
the owner; nothing in it has been applied.

---

## 1. Supabase Auth: sign in with a one-time code (Phase 1A)

The client no longer uses passwords. Sign-in is `supabase.auth.signInWithOtp()` followed
by `verifyOtp({ type: 'email' })`, and the access token it returns is sent to `/api/*`.

### 1.1 Enable email sign-in

- **Authentication → Providers → Email**: enabled.
- **Authentication → Providers → Email → Confirm email**: on (a code is only useful if
  the address is confirmed).
- **Authentication → Providers → Email → Allow new users to sign up**: on. A director
  who has never used the portal must be able to request a code; the portal only opens
  the company once the email is proven.

### 1.2 The email template must contain the code

The default template sends a **link**. A link is not a code, so the dashboard template
has to be replaced.

**Authentication → Email Templates → Magic Link**, suggested body:

```html
<h2>Your sign-in code</h2>
<p>Enter this code on companyfiling.online to open your confirmation statement portal:</p>
<p style="font-size: 24px; letter-spacing: 4px;"><strong>{{ .Token }}</strong></p>
<p>The code expires in about an hour. If you did not ask for it, you can ignore this
email.</p>
```

Keep `{{ .Token }}`. Do not remove it in favour of `{{ .ConfirmationURL }}` — the UI
collects a typed code and has no route that consumes a link.

### 1.3 One-time-code length

**Authentication → Providers → Email → Email OTP Length** (project setting; default 6).

The sign-in field accepts **6 to 10 digits**, so either value works. If you change the
length, no code change is needed.

### 1.4 OTP expiry and rate limits

- **Email OTP Expiry**: the default (1 hour) is what the UI tells the customer.
- Keep the built-in per-address request limits on. The UI also blocks the resend button
  for 60 seconds.

### 1.5 Custom SMTP through Resend

The built-in Supabase mailer is rate limited and not suitable for customers.

- Resend → Domains: verify the sending domain.
- **Authentication → Emails → SMTP Settings**: host `smtp.resend.com`, port `465`,
  username `resend`, password = a Resend API key, sender = the verified address.
- Send a test code to yourself before going live.

### 1.6 Site URL and redirects

**Authentication → URL Configuration**:

- Site URL: `https://www.companyfiling.online`
- Additional redirect URLs: `https://www.companyfiling.online/**` and
  `http://localhost:5173/**` (local development).

The sign-in flow does not need a redirect, but `updateUser({ email })` (the account
email change) sends confirmation links that land on the site, so these must be correct.

### 1.7 What happens to the old password column

`public.users.password_hash` is now ignored. **Do not drop it yet**: existing rows keep
their values and nothing reads them. Removing it is a later, deliberate migration.

---

## 2. Payments (Phase 1B)

### 2.1 The order table has to exist first

Apply `supabase/migrations/20261211120000_cs01_orders.sql` **before** deploying the
Phase 1B code. It creates `public.cs01_orders` with RLS on and no policies, so only the
service role can touch it. Until it exists, `?action=checkout` returns a 500 and
`?action=profile` returns `orders: []` (the portal still loads).

### 2.2 Checkout is created on the server

`POST /api/portal?action=checkout` with `{ "company_number": "…" }`:

- reads the price from `charges` (never from the request),
- refuses a company that is not eligible, or has no confirmation date, or has an
  already-paid order for that statement (409 `already_paid`),
- inserts a `pending` order, creates the Checkout Session, stores `stripe_session_id`
  and returns `{ url }`.

`create-stripe-checkout` is **no longer called**. Leave it deployed until you are
confident nothing else uses it, then delete it.

### 2.3 The webhook is the only thing that can mark an order paid

Create the endpoint in the Stripe dashboard:

- URL: `https://www.companyfiling.online/api/stripe-webhook`
- Events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
  `checkout.session.expired`, `charge.refunded`
- Copy the signing secret into `STRIPE_WEBHOOK_SECRET`.

The handler verifies the signature against the raw body, then moves the order from
`pending` to `paid` with a conditional update. The `transactions` row the admin revenue
figures use is written **only** when that update changes a row, so a duplicated event
cannot double-count a payment. A bad signature gets a 400 and changes nothing.

### 2.4 Local testing

```bash
stripe login
stripe listen --forward-to localhost:3000/api/stripe-webhook
```

Use test card `4242 4242 4242 4242`, any future expiry, any CVC. To reach the Vite dev
server on another port, forward to that port instead (`--forward-to localhost:5173/...`
works only if the function is served; use `vercel dev` for the API locally).

---

## 3. Endpoints in this repository

| Endpoint | Purpose | Auth |
| --- | --- | --- |
| `/api/ch-proxy?path=…` | Read-only Companies House proxy (rewritten from `/api/ch/:path*`) | public, cached 5 min, 30 req/min/IP |
| `/api/portal?action=price` | The price, split into statutory and service fee | public |
| `/api/portal?action=claim` | Link the signed-in email to a company | Bearer token |
| `/api/portal?action=profile` | Register data + this site's filing rows | Bearer token |
| `/api/portal?action=checkout` | Creates the order and the Stripe Checkout Session | Bearer token |
| `/api/portal?action=file` | Re-validates every answer and submits the statement | Bearer token |
| `/api/admin-rest` | Admin PostgREST proxy (allowlisted tables) | Bearer token in `ADMIN_EMAILS` |
| `/api/stripe-webhook` | The only thing that can mark an order paid | Stripe signature |
| `/api/start-filing` | Unchanged response shape; hardened (email check, 5 req/min/IP, no anon-key fallback) | public |

The Companies House key is only read on the server (`api/_lib/ch.js`) and in the Vite dev
proxy (`vite.config.js`). It is no longer in the bundle.

---

## 4. Edge Functions

- **`create-stripe-checkout`**: no longer called (Phase 1B). Safe to delete once you
  have confirmed nothing else uses it.
- **`send-password-notification`**: no longer called from anywhere in this repo (the
  password flows are gone). Safe to delete.
- **`create-veriff-session`**: still called by the client, but the Veriff UI is hidden
  unless `BUSINESS.capabilities.veriffIdv && BUSINESS.acsp.registered`. Phase 2 removes
  the flow.
- **`file-confirmation-statement`**: unchanged in Phase 1A/1B. Phase 2 requires new
  optional fields (`authentication_code`, `registered_email_address`,
  `lawful_purpose_statement`, `directors[].personal_code`, `order_id`, and `amount_paid`
  taken from the order).

---

## 5. Environment variables

Server (Vercel → Project → Settings → Environment Variables):

| Name | Used by |
| --- | --- |
| `SUPABASE_URL` | `api/_lib/supabaseAdmin.js` |
| `SUPABASE_SERVICE_ROLE_KEY` | `api/_lib/supabaseAdmin.js` (no anon fallback any more) |
| `COMPANIES_HOUSE_API_KEY` | `api/_lib/ch.js`, `api/start-filing.js`, Vite dev proxy |
| `STRIPE_SECRET_KEY` | `api/_lib/stripe.js` (checkout sessions) |
| `STRIPE_WEBHOOK_SECRET` | `api/stripe-webhook.js` (signature verification) |
| `SITE_URL` | optional: the public origin used in Checkout return URLs. Defaults to the request origin, then `https://www.companyfiling.online` |
| `ADMIN_EMAILS` | comma-separated accounts allowed into `/admin` and `/api/admin-rest` |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `ADMIN_EMAIL` | `api/company-inquiry.js` |

Build-time, public (these end up in the bundle and that is fine — they are publishable):

| Name | Used by |
| --- | --- |
| `VITE_SUPABASE_URL` | `src/lib/supabaseClient.js` |
| `VITE_SUPABASE_ANON_KEY` | `src/lib/supabaseClient.js` |

If either public value is missing, the sign-in screen says that sign-in is not available
on this build instead of failing silently.

---

## 6. Transitional behaviour, removed later

Until Phase 2 lands, the **browser** still writes to one PostgREST table directly.
That write disappears before Row Level Security is switched on (Phase 1C), which is why
that migration must be applied last.

| Call | Where | Removed by |
| --- | --- | --- |
| `director_verifications` insert | `src/ClientApp.jsx` Veriff callback | Phase 2 (Veriff flow hidden and removed) |

Phase 1B removed the old payment writes: nothing in the browser reads `charges`, `cost`
or writes `transactions` any more.

**Do not enable RLS on `director_verifications` until Phase 2 is deployed.** `cs01_orders`
is already locked down by its own migration.

---

## 7. `file-confirmation-statement` must change before any filing can succeed

Measured on 11 December 2026 — see `docs/PHASE2_ANSWERS.md` for the probes.

What the deployed function does today:

- builds a GovTalk `ConfirmationStatement` envelope with `<GatewayTest>1</GatewayTest>`, i.e.
  a **gateway test** message;
- requires only `company_number` and `statement_date`;
- **ignores** `authentication_code`, `directors[].personal_code`,
  `registered_email_address`, `lawful_purpose_statement` and `directors[].date_of_birth`;
- is rejected by the gateway with `Number 502 / Authorisation Failure` for presenter
  `00072653000`, so no submission succeeds, not even in test mode.

What it has to do:

1. **Authenticate properly.** The presenter ID and CHMD5 credentials must be valid for the
   XML gateway. Nothing else matters until a test submission comes back without a 502.
2. **Send the company authentication code.** The gateway will not authorise a filing
   without it. It arrives as `authentication_code` (6 alphanumeric characters) and must
   **not** be logged or stored.
3. **Send identity-verification details per director.** For each entry in `directors[]`:
   - `personal_code` (11 characters) when the customer supplied one, or
   - `personal_code_already_provided: true` when they confirmed it was already given.
   A missing code for a director whose verification is outstanding makes Companies House
   reject the statement.
4. **Choose the right route.** Use the **Standard** CS01 schema only when verification
   details are being supplied for every director that needs them; otherwise use the
   **Transitional** route. Companies House's software guidance forbids the Standard route
   while anything is still outstanding.
5. **Send `registered_email_address`** (not published on the register) and
   `lawful_purpose_statement: true`.
6. **Return a clear outcome.** The portal treats a response as accepted only when it says
   `accepted: true` (or `status: 'accepted'`); anything else is stored as a rejection and
   shown with a friendly reason. Include `filing_reference` and `mode` (`'live'` or
   `'test'`) so the portal can show the test-mode banner and never claim acceptance for a
   test run.
7. **Idempotency.** `order_id` is included; a repeated call for the same order must not
   submit twice.

Until that work is done, `BUSINESS.capabilities.filingEnabled` stays `false`. While it is
false:

- `?action=checkout` returns 503 `filing_unavailable` and **no money is taken**;
- `?action=file` runs every check and then returns 503 `filing_not_enabled`, logging the
  payload with the codes redacted.

Set `filingEnabled: true` in `src/content/business.js` only after a test-mode filing has
been accepted end to end.

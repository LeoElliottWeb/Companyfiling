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

## 2. Endpoints in this repository

| Endpoint | Purpose | Auth |
| --- | --- | --- |
| `/api/ch-proxy?path=…` | Read-only Companies House proxy (rewritten from `/api/ch/:path*`) | public, cached 5 min, 30 req/min/IP |
| `/api/portal?action=price` | The price, split into statutory and service fee | public |
| `/api/portal?action=claim` | Link the signed-in email to a company | Bearer token |
| `/api/portal?action=profile` | Register data + this site's filing rows | Bearer token |
| `/api/start-filing` | Unchanged response shape; hardened (email check, 5 req/min/IP, no anon-key fallback) | public |

The Companies House key is only read on the server (`api/_lib/ch.js`) and in the Vite dev
proxy (`vite.config.js`). It is no longer in the bundle.

---

## 3. Edge Functions

- **`create-stripe-checkout`**: still called by the client in Phase 1A. Phase 1B replaces
  it with a server-created Checkout Session and stops calling it; the function can be
  left deployed until then.
- **`send-password-notification`**: no longer called from anywhere in this repo (the
  password flows are gone). It can be deleted once you are sure nothing else uses it.
- **`create-veriff-session`**: still called by the client, but the Veriff UI is hidden
  unless `BUSINESS.capabilities.veriffIdv && BUSINESS.acsp.registered`. Phase 2 removes
  the flow.
- **`file-confirmation-statement`**: unchanged in Phase 1A. Phase 2 requires new optional
  fields (`authentication_code`, `registered_email_address`, `lawful_purpose_statement`,
  `directors[].personal_code`, `order_id`, and `amount_paid` taken from the order).

---

## 4. Environment variables

Server (Vercel → Project → Settings → Environment Variables):

| Name | Used by |
| --- | --- |
| `SUPABASE_URL` | `api/_lib/supabaseAdmin.js` |
| `SUPABASE_SERVICE_ROLE_KEY` | `api/_lib/supabaseAdmin.js` (no anon fallback any more) |
| `COMPANIES_HOUSE_API_KEY` | `api/_lib/ch.js`, `api/start-filing.js`, Vite dev proxy |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `ADMIN_EMAIL` | `api/company-inquiry.js` |

Build-time, public (these end up in the bundle and that is fine — they are publishable):

| Name | Used by |
| --- | --- |
| `VITE_SUPABASE_URL` | `src/lib/supabaseClient.js` |
| `VITE_SUPABASE_ANON_KEY` | `src/lib/supabaseClient.js` |

If either public value is missing, the sign-in screen says that sign-in is not available
on this build instead of failing silently.

---

## 5. Transitional behaviour, removed later

Until the next two phases land, the **browser** still talks to PostgREST directly in
three places. All three disappear before Row Level Security is switched on (Phase 1C),
which is why that migration must be applied last.

| Call | Where | Removed by |
| --- | --- | --- |
| `charges`, `cost`, `transactions` (recording a payment) | `src/ClientApp.jsx` payment-return effect | Phase 1B (Stripe webhook) |
| `director_verifications` insert | `src/ClientApp.jsx` Veriff callback | Phase 2 (Veriff flow hidden and removed) |

**Do not enable RLS on `charges`, `cost`, `transactions` or `director_verifications`
until those phases are deployed.**

# Security notes

## 1. Rotate these now

The values below were hardcoded in `src/ClientApp.jsx` and `src/App.jsx` and have been
shipped in the public bundle, so they must be treated as public.

| Secret | Where it was | What to do |
| --- | --- | --- |
| Companies House API key `ca7f…` | `src/ClientApp.jsx`, `src/App.jsx` | Revoke it in the Companies House developer hub, create a new application key, and set `COMPANIES_HOUSE_API_KEY` in Vercel and in your local `.env`. |
| Admin password `batman123` | `src/App.jsx` (`ADMIN_UID` / `ADMIN_PWD`) | Deleted. Nothing uses it any more, but treat it as compromised: it is in git history. Do not reuse it anywhere. |
| Supabase publishable key `sb_publishable_…` | `src/ClientApp.jsx`, `src/App.jsx` | This key is **public by design** and safe to expose. It is now read from `VITE_SUPABASE_ANON_KEY` instead of a literal. Rotating it would not improve security; RLS (which is now on) is what protects the data. |

Check the rest of the history yourself:

```bash
git log -p --all | grep -n -E "sk_live|sk_test|service_role|whsec_|ca7f120b|batman123"
```

Anything listed there needs rotation, even if the file has since changed.

## 2. Where keys may live

- Server secrets (`SUPABASE_SERVICE_ROLE_KEY`, `COMPANIES_HOUSE_API_KEY`,
  `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `RESEND_API_KEY`, `ADMIN_EMAILS`) are read
  from `process.env` inside `api/_lib/*` only. Never give one a `VITE_` prefix, because
  that prefix copies the value into the browser bundle.
- `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are public and expected in the bundle.
- `.env` files are git-ignored; `.env.example` lists the names with no values.

The greps that must stay empty after any change:

```bash
grep -rn "batman123\|ca7f120b\|ADMIN_PWD\|sb_publishable" src/ api/
grep -rn "service_role" src/
```

## 3. What now stops the old attacks

| Old problem | Now |
| --- | --- |
| Anyone could take over an account by matching company number + email | Sign-in is a one-time code sent to the address, and the API only trusts the resulting access token |
| Anyone could read scraped lead emails by typing a company number | The pre-sign-in card is built from `/api/ch` (public register) only; `companies.email` is never returned |
| The browser could mark a payment as made | Only `/api/stripe-webhook` (signature-verified) can set `paid` |
| The browser could pick the price | The price is read from `charges` on the server |
| `/admin` could be opened by setting a localStorage flag | `/api/admin-rest` requires a valid token whose email is in `ADMIN_EMAILS` |
| The whole database was readable with the publishable key | RLS is on for every table, with no policies |

## 4. Turn on GitHub secret scanning

Settings → Code security → **Secret scanning** and **Push protection**. This repository
has had secrets committed, so alerts are expected at first; treat each one as a rotation
task rather than dismissing it.

## 5. Reporting a vulnerability

There is no published security contact yet: `BUSINESS.supportEmail` in
`src/content/business.js` is `null`. Once the owner supplies it, add
`public/.well-known/security.txt` with a `Contact:` line and the date, and put the same
address in the shared footer. Until then, report problems directly to the operator named
in the footer.

## 6. Headers

`vercel.json` sets HSTS, `nosniff`, a referrer policy, a permissions policy,
`X-Frame-Options: DENY` and a **report-only** Content-Security-Policy. The CSP is switched
to enforcing in Phase 7, after the remaining inline styles have moved into a stylesheet.

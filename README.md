# companyfiling.online

Marketing site and client portal for **companyfiling.online**, an independent
Confirmation Statement (CS01) filing service operated by NoirSoft Ltd
(Companies House no. 15337702). It is not affiliated with Companies House.

## Two entry points

| URL | Document | What it is |
| --- | --- | --- |
| `/` | `index.html` | The landing page. Plain HTML + compiled CSS; every word is in the source, so it renders with JavaScript disabled. |
| `/client`, `/start`, `/admin`, `/scraper` | `client.html` → `src/main.jsx` | React client portal / admin / scraper. Not indexed. |

`/info` and `/info/index.html` were the old addresses of the landing page. Both
answer `301 → /` (see `redirects` in `vercel.json`; the Vite dev server mirrors
this through the `routing-parity` plugin in `vite.config.js`). `companyfiling.online`
(apex) is `301`-redirected to `https://www.companyfiling.online`, the canonical host
used by `<link rel="canonical">`, `robots.txt` and `sitemap.xml`.

## Styles

The landing page uses Tailwind, but it is compiled at build time by
`@tailwindcss/vite` from `src/landing.css` — there is no `cdn.tailwindcss.com`
script, so the design does not depend on JavaScript. Inter is self-hosted from
`public/fonts/` (SIL OFL, licence included), so opening the page makes no
third-party requests.

## Confirmed business facts

Supplied by the owner on 12 December 2026 (matches the Companies House record
for company number 15337702):

| Fact | Value |
| --- | --- |
| Legal entity | NoirSoft Ltd |
| Company number | 15337702 |
| Incorporated | 9 December 2023 |
| Registered office | 45 St Marys Road, London, W5 5RG |
| Support email | support@companyfiling.online (the public contact address — `sales@noirsoft.net` is only the internal/admin login) |
| VAT | Not VAT registered — so no VAT is added to the £75 fee |
| ICO | Not registered with the Information Commissioner (owner is reviewing) |
| Phone | None — no telephone number is published |
| ACSP status | **Yes** — registered as a Companies House authorised agent (confirmed by the owner, 12 Dec 2026). Identities are verified in-house through Veriff. The supervisory body for AML is not named anywhere yet. |

The registered office and support email are published in the schema.org
`Organization` in `index.html`. **No `{{PLACEHOLDER}}` tokens are left in the
published pages.** The values that replaced them are commitments the rest of the
system has to keep:

| Promise on the site | Where |
| --- | --- |
| Receipt emailed "usually within a few minutes" of acceptance | benefits card |
| Authentication code stored encrypted at rest, deleted once the filing is accepted and the receipt sent | `#your-data` |
| Hosting: Vercel (site) and Supabase (database) | `#your-data` |
| Support answered within one working day, Mon–Fri 9am–5pm UK time | `#about` |
| Rejected because of our error: correct and resubmit free, or refund the £25 | pricing band, `/refund` |

No telephone number is published; contact is by email or post only. The ICO and
VAT statuses are recorded here for accuracy but are **not printed on the site**
(owner's request, 12 Dec 2026). The ACSP status is stated on the site (identity
section, About block, footer, Terms, Privacy); the AML supervisor is deliberately
not named because it has not been supplied.

## Document pages

`/privacy`, `/terms`, `/refund`, `/cookies`, `/complaints` and `/contact` are
static files in `public/` (`privacy.html` … `contact.html`) sharing
`public/legal.css`; the footer links the clean URLs and `vercel.json` plus the
dev-server plugin rewrite them to the `.html` files. `/refund` replaces the
interim `/refunds.html`, which now answers `301 → /refund`.

These pages are published and indexable, and all seven URLs are listed in
`sitemap.xml`. They describe what the site actually does, including the live
Veriff identity check. The retention periods (6 years / 12 months / 24 months),
the refund triggers, the 5 and 10 working-day complaint timeframes and the 5
working-day refund handling are owner-chosen policy, not legal advice — update
them if the process changes. `/refund` stays provisional until the final
guarantee wording is agreed.

### Cookies

Measured on the built page: no first-party cookies, no `localStorage` on the
marketing pages. The only cookie is `__cf_bm` (30 min, Cloudflare bot
protection) set by the Cal.com embed when the booking calendar loads; the client
area stores its session in `localStorage` under `noirsoft_client_session`, and
the Veriff frame may store data on its own domain while an identity check is
open. All of that is strictly necessary, so there is **no cookie banner** — keep
it that way unless analytics or advertising is added.

## Development

```bash
PUPPETEER_SKIP_DOWNLOAD=true npm install
npm run dev        # http://localhost:5173
npm run build      # dist/index.html + dist/client.html
npm run preview    # serves dist/ (no Vercel rewrites/redirects)
```

API calls are proxied to Companies House and Supabase by `vite.config.js` in
development. Redirects and SPA rewrites are only fully exercised in production
(`vercel.json`); the dev server approximates them.

## Veriff identity verification

`/api/create-veriff-session` creates Veriff InContext SDK sessions server-side.
Configure it on Vercel with:

| Variable | Purpose |
| --- | --- |
| `VERIFF_API_KEY` | Veriff integration API key (`X-AUTH-CLIENT`) |
| `VERIFF_SHARED_SECRET` | Optional shared secret for `X-HMAC-SIGNATURE` |
| `VERIFF_API_BASE` | Optional API base URL override (default `https://stationapi.veriff.com`) |

If the Vercel endpoint is unavailable or not configured, the client falls back
to the Supabase Edge Function `create-veriff-session`. A Veriff `401` / code
`1804` (“Integration with the API key … is not active”) means the key itself is
disabled in Veriff — create or activate an integration key in the Veriff
Customer Portal and put it in the server environment.

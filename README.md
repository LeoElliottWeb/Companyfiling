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
| Support email | support@noirsoft.net (the public contact address — `sales@noirsoft.net` is only the internal/admin login) |
| VAT | Not VAT registered — so no VAT is added to the £75 fee |
| ICO | Not registered with the Information Commissioner (owner is reviewing) |
| Phone | None — no telephone number is published |
| ACSP status / AML supervision | Not held, and not claimed anywhere on the site |

The registered office and support email are published in the schema.org
`Organization` in `index.html`. Anything still unknown stays a
`{{PLACEHOLDER}}` token instead of a guess: `{{ACSP_STATUS}}`, `{{AML_SUPERVISOR}}`
and `{{TEAM_NAMES}}` for the trust pages that are still to be written. No
telephone number and no placeholder for one are published anywhere: contact is
by email or post only. The ICO and VAT statuses are recorded here for accuracy
but are **not printed on the site** (owner's request, 12 Dec 2026).

## Document pages

`/privacy`, `/terms`, `/refund`, `/cookies`, `/complaints` and `/contact` are
static files in `public/` (`privacy.html` … `contact.html`) sharing
`public/legal.css`; the footer links the clean URLs and `vercel.json` plus the
dev-server plugin rewrite them to the `.html` files. `/refund` replaces the
interim `/refunds.html`, which now answers `301 → /refund`.

**Every page carries `<!-- DRAFT – requires legal review -->` and is `noindex`.**
The retention periods, refund triggers and complaint timeframes in them are
proposals, not agreed policy — they must be reviewed before launch. Veriff is
bundled in the client portal but its flow is unreachable, so it is deliberately
not described in the privacy draft; add it only if that feature ships.

### Cookies

Measured on the built page: no first-party cookies, no `localStorage` on the
marketing pages. The only cookie is `__cf_bm` (30 min, Cloudflare bot
protection) set by the Cal.com embed when the booking calendar loads; the client
area stores its session in `localStorage` under `noirsoft_client_session`. All of
that is strictly necessary, so there is **no cookie banner** — keep it that way
unless analytics or advertising is added.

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

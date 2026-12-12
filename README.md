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

`public/privacy.html`, `terms.html`, `refunds.html`, `cookies.html`,
`complaints.html` and `contact.html` are linked from the footer and share
`public/legal.css`. **The five policy pages are honest placeholders** — they say
what the finished document will cover and point at the support address; they are
`noindex` and must be replaced with real legal text before launch. `contact.html`
already carries the real contact details (email, registered office, company
number). The previous `privacy.html` was a leftover policy for a different
service (a chess app) and has been removed.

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

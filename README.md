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
| Support email | sales@noirsoft.net |
| VAT | Not VAT registered — so no VAT is added to the £75 fee |
| ICO | Not registered with the Information Commissioner (owner is reviewing) |
| Phone | Not supplied |
| ACSP status / AML supervision | Not held, and not claimed anywhere on the site |

The registered office and support email are published in the schema.org
`Organization` in `index.html`. Anything still unknown stays a
`{{PLACEHOLDER}}` token instead of a guess: `{{PHONE}}`, plus
`{{ACSP_STATUS}}`, `{{AML_SUPERVISOR}}` and `{{TEAM_NAMES}}` for the trust
pages that are still to be written.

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

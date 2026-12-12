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

## Placeholders

Facts the company has not supplied are left as `{{PLACEHOLDER}}` tokens rather
than guessed. They currently appear in the schema.org block in `index.html`:

- `{{REGISTERED_ADDRESS}}`
- `{{SUPPORT_EMAIL}}`
- `{{PHONE}}`

Replace them before relying on the structured data.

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

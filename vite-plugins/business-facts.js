// Build-time facts and conditionals for the plain HTML pages (the legal pages, and the
// landing page once Phase 4 moves it into the Vite build).
//
//   {{fact:path.to.value}}              -> the value, HTML-escaped, or [OWNER: …]
//   <!--if:path-->…<!--endif:path-->    -> kept only when the fact is truthy
//   <!--ifnot:path-->…<!--endif:path--> -> kept only when the fact is known AND falsy
//   <!--footer-->                       -> the shared footer
//   <!--faq-->                          -> the FAQ list, from src/content/faq.js
//   <!--jsonld-->                       -> Organization + FAQPage structured data
//
// A `null` fact satisfies neither conditional on purpose: a page must never claim
// "no VAT is charged" merely because the owner has not answered yet.

import { fact, isKnown } from '../src/content/business.js';
import { faqItems } from '../src/content/faq.js';
import { renderFooterHtml } from '../src/content/footer.js';
import { renderJsonLd } from '../src/content/structuredData.js';
import { escapeHtml } from '../src/lib/html.js';

const FACT_PATTERN = /\{\{fact:([a-zA-Z0-9_.]+)\}\}/g;

// Dev-server paths that only exist because of the rewrites in vercel.json.
const DEV_REWRITES = {
    '/privacy': '/legal/privacy.html',
    '/privacy.html': '/legal/privacy.html',
    '/terms': '/legal/terms.html',
    '/complaints': '/legal/complaints.html',
    '/cookies': '/legal/cookies.html',
    '/accessibility': '/legal/accessibility.html',
    '/info': '/info/index.html',
    '/info/': '/info/index.html',
};

function isTruthy(path) {
    const value = fact(path);
    return value !== null && value !== undefined && value !== '' && value !== false;
}


/**
 * Pure transform, exported so it can be tested without a build.
 * `footer: false` leaves the <!--footer--> comment in place.
 */
export function transformHtml(html, { footer = true } = {}) {
    // Conditionals first: a block may hold placeholders for facts that are unset.
    let out = String(html).replace(
        /<!--(if|ifnot):([a-zA-Z0-9_.]+)-->([\s\S]*?)<!--endif:\2-->/g,
        (_match, keyword, path, inner) => {
            const keep = keyword === 'if' ? isTruthy(path) : isKnown(path) && !isTruthy(path);
            return keep ? inner : '';
        }
    );

    out = out.replace(FACT_PATTERN, (_match, path) => {
        const value = fact(path);
        if (value === null || value === undefined || value === '') {
            return `[OWNER: ${path}]`;
        }
        if (typeof value === 'boolean') return value ? 'yes' : 'no';
        return escapeHtml(value);
    });

    if (footer) out = out.replaceAll('<!--footer-->', renderFooterHtml());
    if (out.includes('<!--faq-->')) out = out.replace('<!--faq-->', renderFaqHtml());
    if (out.includes('<!--jsonld-->')) out = out.replace('<!--jsonld-->', renderJsonLd());

    return out;
}

/** The FAQ as `<details>` elements, first one open. */
function renderFaqHtml() {
    return faqItems()
        .map(
            (item, index) =>
                `<details class="cf-faq"${index === 0 ? ' open' : ''}>` +
                `<summary class="cf-faq-q">${escapeHtml(item.q)}</summary>` +
                `<p class="cf-faq-a">${escapeHtml(item.a)}</p>` +
                `</details>`
        )
        .join('\n');
}

export default function businessFacts() {
    return {
        name: 'companyfiling:business-facts',
        transformIndexHtml: {
            order: 'pre',
            handler(html) {
                return transformHtml(html);
            },
        },
        configureServer(server) {
            // vercel.json serves /privacy etc.; make the dev server agree.
            server.middlewares.use((req, _res, next) => {
                const [path, query] = String(req.url || '').split('?');
                const target = DEV_REWRITES[path];
                if (target) req.url = query ? `${target}?${query}` : target;
                next();
            });
        },
    };
}

export { DEV_REWRITES };

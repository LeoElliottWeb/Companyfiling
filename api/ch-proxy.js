// Public, read-only proxy for the Companies House API.
//
// The browser must never hold the Companies House key, and the key has a hard rate
// limit (600 requests per 5 minutes), so this endpoint:
//   * only allows the handful of read paths the site actually uses;
//   * validates the company number and the search query;
//   * caches for 5 minutes at the edge with a stale window, and
//   * caps each IP at 30 requests per minute.
//
// Reached through the rewrite /api/ch/:path* -> /api/ch-proxy?path=:path*.

import { chGet, CompaniesHouseError } from './_lib/ch.js';
import { allowMethods, fail, handleError, sendJson } from './_lib/http.js';
import { enforceRateLimit } from './_lib/rateLimit.js';
import { COMPANY_NUMBER_PATTERN, normaliseCompanyNumber } from '../src/lib/companyNumber.js';
import { clampString } from './_lib/validate.js';

const CACHE_HEADERS = {
    'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
};

const COMPANY_PATHS = [
    { pattern: /^company\/([A-Za-z0-9]+)$/, build: (n) => `company/${n}` },
    { pattern: /^company\/([A-Za-z0-9]+)\/officers$/, build: (n) => `company/${n}/officers` },
    {
        pattern: /^company\/([A-Za-z0-9]+)\/persons-with-significant-control$/,
        build: (n) => `company/${n}/persons-with-significant-control`,
    },
    { pattern: /^company\/([A-Za-z0-9]+)\/filing-history$/, build: (n) => `company/${n}/filing-history` },
];

const SEARCH_PATH = /^search\/companies$/;
const MAX_SEARCH_QUERY = 100;
const MAX_ITEMS_PER_PAGE = 10;

export default async function handler(req, res) {
    try {
        if (!allowMethods(req, res, ['GET'])) return;

        enforceRateLimit(req, res, { route: 'ch-proxy', limit: 30 });

        const params = readQuery(req);
        const path = normalisePath(params.path);

        // Company paths.
        for (const { pattern, build } of COMPANY_PATHS) {
            const match = pattern.exec(path);
            if (!match) continue;

            const companyNumber = normaliseCompanyNumber(match[1]);
            if (!COMPANY_NUMBER_PATTERN.test(companyNumber)) {
                return fail(res, 400, 'invalid_company_number', 'That is not a company number we recognise.');
            }

            const data = await callCompaniesHouse(res, build(companyNumber), filterParams(params, []));
            if (!data) return res;
            return sendJson(res, 200, data, CACHE_HEADERS);
        }

        // Company search, used by the landing page combobox.
        if (SEARCH_PATH.test(path)) {
            const query = clampString(params.q, MAX_SEARCH_QUERY + 1);
            if (!query) {
                return fail(res, 400, 'missing_query', 'Type a company name or number to search.');
            }
            if (query.length > MAX_SEARCH_QUERY) {
                return fail(res, 400, 'query_too_long', 'That search is too long. Try fewer words.');
            }

            const requested = Number.parseInt(params.items_per_page, 10);
            const itemsPerPage = Number.isFinite(requested)
                ? Math.min(Math.max(requested, 1), MAX_ITEMS_PER_PAGE)
                : 5;

            const data = await callCompaniesHouse(res, 'search/companies', {
                q: query,
                items_per_page: itemsPerPage,
            });
            if (!data) return res;
            return sendJson(res, 200, data, CACHE_HEADERS);
        }

        return fail(res, 404, 'unsupported_path', 'That Companies House request is not supported by this site.');
    } catch (error) {
        return handleError(res, error);
    }
}

/** Call Companies House and turn its failures into safe responses. Null = already sent. */
async function callCompaniesHouse(res, path, query) {
    try {
        return await chGet(path, query);
    } catch (error) {
        if (error instanceof CompaniesHouseError && error.status === 404) {
            fail(res, 404, 'company_not_found', "We couldn't find that company on the Companies House register.");
            return null;
        }
        console.error('[api] ch-proxy upstream failure:', error?.message || error);
        fail(
            res,
            502,
            'companies_house_unavailable',
            'Companies House is not responding right now. Please try again in a moment.'
        );
        return null;
    }
}

function normalisePath(rawPath) {
    const raw = rawPath ?? '';
    const value = Array.isArray(raw) ? raw.join('/') : String(raw);
    let decoded = value;
    try {
        decoded = decodeURIComponent(value);
    } catch {
        // Leave it as received; the allowlist will reject anything odd.
    }
    return decoded.replace(/^\/+|\/+$/g, '').replace(/\/{2,}/g, '/');
}

function readQuery(req) {
    if (req.query && typeof req.query === 'object') return req.query;
    try {
        const url = new URL(req.url || '/', 'http://localhost');
        return Object.fromEntries(url.searchParams.entries());
    } catch {
        return {};
    }
}

function filterParams(params, allowed) {
    const out = {};
    for (const name of allowed) {
        if (params[name] !== undefined) out[name] = params[name];
    }
    return out;
}

// Exported for the unit tests, which assert the allowlist directly.
export { COMPANY_PATHS, MAX_ITEMS_PER_PAGE, MAX_SEARCH_QUERY, SEARCH_PATH };

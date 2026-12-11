// Generic PostgREST proxy for the admin pages.
//
// Access is decided here, on the server: the caller must present a valid Supabase
// access token, and that token's email must appear in ADMIN_EMAILS (comma separated).
// The browser therefore holds no service key and cannot make itself an admin by
// setting a flag in localStorage.
//
// Only an allowlist of tables is reachable, embedded selects are refused (they would
// read other tables through a `select=...,table(*)`), and `password_hash` is removed
// from anything that touches `users`.

import { requireUser } from './_lib/auth.js';
import { requireEnv, optionalEnv } from './_lib/env.js';
import { allowMethods, handleError, HttpError, readJson, sendJson } from './_lib/http.js';
import { enforceRateLimit } from './_lib/rateLimit.js';

const ALLOWED_TABLES = new Set([
    'companies',
    'charges',
    'cost',
    'transactions',
    'users',
    'visitors',
    'signup_stats',
    'confirmation_statements',
    'director_verifications',
    'cs01_orders',
]);

const METHODS = ['GET', 'POST', 'PATCH', 'DELETE'];
const MAX_BODY_BYTES = 262_144;

export default async function handler(req, res) {
    try {
        const method = allowMethods(req, res, METHODS);
        if (!method) return;

        enforceRateLimit(req, res, { route: 'admin-rest', limit: 120 });

        const admin = await requireAdmin(req);
        const { path, query } = readRequest(req);

        // No table requested: the client is asking "may I, and as whom?".
        if (!path) {
            return sendJson(res, 200, { ok: true, email: admin.email });
        }

        const table = parseTable(path);
        // `select=*,users(*)` would read another table through an embed.
        if (String(query.get('select') || '').includes('(')) {
            throw new HttpError(400, 'unsupported_query', 'That admin query is not supported.');
        }

        // DELETE carries no body in any admin flow, so it is never read.
        const body = method === 'POST' || method === 'PATCH'
            ? await readJson(req, { limit: MAX_BODY_BYTES })
            : null;

        const upstream = await fetch(upstreamUrl(table, query.toString()), {
            method,
            headers: upstreamHeaders(req, table),
            body: body === null ? undefined : JSON.stringify(body),
        });

        return await relay(res, upstream, table);
    } catch (error) {
        return handleError(res, error);
    }
}

// ─────────────────────────────── access ───────────────────────────────

function adminEmails() {
    return optionalEnv('ADMIN_EMAILS', '')
        .split(',')
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean);
}

async function requireAdmin(req) {
    const user = await requireUser(req);
    const allowed = adminEmails();

    if (allowed.length === 0) {
        throw new HttpError(
            503,
            'admin_not_configured',
            'The admin area is not configured yet. Please set ADMIN_EMAILS on the server.'
        );
    }
    if (!allowed.includes(user.email)) {
        console.warn('[admin-rest] refused a non-admin account:', user.email);
        throw new HttpError(403, 'not_admin', 'This account does not have access to the admin area.');
    }
    return user;
}

// ─────────────────────────────── routing ───────────────────────────────

/**
 * Split the request into the target path and its PostgREST parameters.
 *
 * The Vercel rewrite only captures the path (`?path=rest/v1/companies`); the original
 * query string arrives as separate parameters, so it is rebuilt here. That also means
 * the filters keep their meaning instead of being pasted together by hand.
 */
function readRequest(req) {
    const incoming = readQuery(req);
    const rawPath = Array.isArray(incoming.path) ? incoming.path.join('/') : String(incoming.path ?? '');

    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(incoming)) {
        if (key === 'path') continue;
        if (Array.isArray(value)) value.forEach((item) => query.append(key, item));
        else query.append(key, value);
    }

    return { path: decodePath(rawPath), query };
}

function decodePath(value) {
    let decoded = String(value);
    try {
        decoded = decodeURIComponent(decoded);
    } catch {
        // Leave it as received; the table allowlist will reject anything odd.
    }
    return decoded
        .replace(/^\/+|\/+$/g, '')
        .replace(/^rest\/v1\//, '');
}

/** `rest/v1/companies` -> `companies`, and only if it is on the allowlist. */
function parseTable(path) {
    if (!/^[a-z_]+$/.test(path) || !ALLOWED_TABLES.has(path)) {
        throw new HttpError(400, 'unsupported_path', 'That admin request is not supported.');
    }
    return path;
}

function readQuery(req) {
    if (req.query && typeof req.query === 'object') return req.query;
    try {
        return Object.fromEntries(new URL(req.url || '/', 'http://localhost').searchParams.entries());
    } catch {
        return {};
    }
}

// ─────────────────────────────── upstream ───────────────────────────────

function upstreamUrl(table, query) {
    const base = requireEnv('SUPABASE_URL').replace(/\/+$/, '');
    return `${base}/rest/v1/${table}${query ? `?${query}` : ''}`;
}

function upstreamHeaders(req, table) {
    const key = requireEnv('SUPABASE_SERVICE_ROLE_KEY');
    const headers = {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
    };

    // The admin UI relies on counting and representation hints.
    const prefer = req.headers?.prefer;
    if (prefer) headers.Prefer = String(prefer);

    // Belt and braces: never ask PostgREST for the legacy password column.
    if (table === 'users' && headers.Prefer) {
        headers.Prefer = headers.Prefer.replace(/,?\s*return=representation/g, '');
    }
    return headers;
}

/** Pass the response through, minus the password column on `users`. */
async function relay(res, upstream, table) {
    const text = await upstream.text();
    const contentType = upstream.headers.get('content-type') || '';

    if (table === 'users' && contentType.includes('application/json')) {
        const cleaned = stripPasswordHash(parseOrNull(text));
        const headers = {};
        const contentRange = upstream.headers.get('content-range');
        if (contentRange) headers['Content-Range'] = contentRange;
        if (upstream.headers.get('content-profile')) {
            headers['Content-Profile'] = upstream.headers.get('content-profile');
        }
        return sendJson(res, upstream.status, cleaned, headers);
    }

    if (contentType.includes('application/json')) {
        const headers = {};
        const contentRange = upstream.headers.get('content-range');
        if (contentRange) headers['Content-Range'] = contentRange;
        return sendJson(res, upstream.status, parseOrNull(text), headers);
    }

    return sendJson(res, upstream.status, { ok: upstream.ok, body: text.slice(0, 2000) });
}

function parseOrNull(text) {
    if (!text) return null;
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
}

function stripPasswordHash(payload) {
    if (Array.isArray(payload)) return payload.map(stripRow);
    if (payload && typeof payload === 'object') return stripRow(payload);
    return payload;
}

function stripRow(row) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return row;
    const { password_hash: _passwordHash, ...rest } = row;
    return rest;
}

// Exported for the unit tests.
export { ALLOWED_TABLES, parseTable, stripPasswordHash };

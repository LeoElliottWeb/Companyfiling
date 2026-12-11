// Request/response plumbing shared by the API functions.
//
// Rule: the JSON we send a customer may say what went wrong and what to do about it,
// but never contains a Postgres, Stripe or HTTP string. Technical detail goes to the
// server log only.

export const MAX_BODY_BYTES = 32_768;

export class HttpError extends Error {
    constructor(status, code, message, { detail = null, headers = {} } = {}) {
        super(message);
        this.name = 'HttpError';
        this.status = status;
        this.code = code;
        this.detail = detail;
        this.headers = headers;
    }
}

/**
 * Check the method and answer 405 when it is not allowed.
 * Returns the uppercased method, or null when the response has already been sent.
 */
export function allowMethods(req, res, methods) {
    const method = String(req.method || 'GET').toUpperCase();
    if (methods.includes(method)) return method;

    res.setHeader('Allow', methods.join(', '));
    sendJson(res, 405, {
        ok: false,
        error: { code: 'method_not_allowed', message: 'That request method is not supported.' },
    });
    return null;
}

/** Send a JSON body. Cache-Control defaults to no-store; pass headers to override. */
export function sendJson(res, status, body, headers = {}) {
    const merged = { 'Cache-Control': 'no-store', ...headers };
    for (const [name, value] of Object.entries(merged)) {
        res.setHeader(name, value);
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.statusCode = status;
    res.end(JSON.stringify(body));
    return res;
}

/**
 * Send a user-safe failure. `detail` is logged server-side only, so it is the place
 * for the real reason (upstream status, row id, and so on).
 */
export function fail(res, status, code, message, { detail = null, headers = {} } = {}) {
    if (detail) console.error(`[api] ${code}: ${detail}`);
    return sendJson(res, status, { ok: false, error: { code, message } }, headers);
}

/** Turn anything thrown by a handler into a safe response. */
export function handleError(res, err) {
    if (err instanceof HttpError) {
        if (err.detail) console.error(`[api] ${err.code}: ${err.detail}`);
        return fail(res, err.status, err.code, err.message, { headers: err.headers });
    }
    console.error('[api] unhandled error:', err?.message || err, err?.stack || '');
    return fail(
        res,
        500,
        'server_error',
        'Something went wrong on our side. Please try again in a moment.'
    );
}

/**
 * Read and parse a JSON request body with a hard size limit.
 *
 * Vercel's Node helpers only parse the body when `req.body` is touched, so a handler
 * that needs the raw bytes (the Stripe webhook) must never call this.
 */
export async function readJson(req, { limit = MAX_BODY_BYTES } = {}) {
    if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
        return req.body;
    }

    if (typeof req.body === 'string' || Buffer.isBuffer(req.body)) {
        const raw = Buffer.from(req.body);
        if (raw.length > limit) {
            throw new HttpError(413, 'payload_too_large', 'That request was too large.');
        }
        return raw.length === 0 ? {} : parseJson(raw);
    }

    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
        total += chunk.length;
        if (total > limit) {
            throw new HttpError(413, 'payload_too_large', 'That request was too large.');
        }
        chunks.push(Buffer.from(chunk));
    }

    const raw = Buffer.concat(chunks);
    return raw.length === 0 ? {} : parseJson(raw);
}

function parseJson(raw) {
    try {
        return JSON.parse(raw.toString('utf8'));
    } catch {
        throw new HttpError(400, 'invalid_json', 'We could not read that request.');
    }
}

/** Best-effort client IP for rate limiting. Not trustworthy behind a proxy chain. */
export function getClientIp(req) {
    const forwarded = req.headers?.['x-forwarded-for'];
    const first = Array.isArray(forwarded) ? forwarded[0] : String(forwarded || '').split(',')[0];
    return first.trim() || req.socket?.remoteAddress || 'unknown';
}

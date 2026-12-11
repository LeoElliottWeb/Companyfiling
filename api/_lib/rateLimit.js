// Best-effort rate limiting.
//
// This is a token bucket held in the memory of one server instance. It is a speed
// bump, not a guarantee: a burst spread over several instances, or a cold start, can
// exceed it. It exists to protect the Companies House key and the mail provider from
// accidents and cheap abuse, and it must not be relied on for anything else.

import { getClientIp, HttpError } from './http.js';

const buckets = new Map();
const MAX_BUCKETS = 5000;

function takeToken(key, { limit, windowMs }) {
    const now = Date.now();
    const refillPerMs = limit / windowMs;

    let bucket = buckets.get(key);
    if (!bucket) {
        bucket = { tokens: limit, updatedAt: now };
        buckets.set(key, bucket);
        if (buckets.size > MAX_BUCKETS) prune(now, windowMs);
    } else {
        bucket.tokens = Math.min(limit, bucket.tokens + (now - bucket.updatedAt) * refillPerMs);
        bucket.updatedAt = now;
    }

    if (bucket.tokens < 1) {
        const waitMs = (1 - bucket.tokens) / refillPerMs;
        return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000)) };
    }

    bucket.tokens -= 1;
    return { allowed: true, retryAfterSeconds: 0 };
}

function prune(now, windowMs) {
    for (const [key, bucket] of buckets) {
        if (now - bucket.updatedAt > windowMs) buckets.delete(key);
    }
}

/**
 * Charge one token to this IP for this route, or throw a 429.
 * `route` keeps the buckets of different endpoints apart.
 */
export function enforceRateLimit(req, res, { route, limit, windowMs = 60_000 }) {
    const result = takeToken(`${route}:${getClientIp(req)}`, { limit, windowMs });
    if (result.allowed) return;

    res.setHeader('Retry-After', String(result.retryAfterSeconds));
    throw new HttpError(
        429,
        'rate_limited',
        'Too many requests from this connection. Please wait a minute and try again.'
    );
}

/** Test helper: forget every bucket. */
export function resetRateLimits() {
    buckets.clear();
}

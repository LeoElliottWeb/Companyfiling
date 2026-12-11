// Helpers for the API unit tests. Vercel ignores everything under api/_lib, so this
// file never becomes an endpoint.

import { Readable } from 'node:stream';

/**
 * Minimal stand-in for a Node response, exposing what our helpers touch:
 * setHeader/getHeader, statusCode, end, plus the Express-style status()/json()
 * used by the older handlers.
 */
export function createMockResponse() {
    return {
        statusCode: 200,
        headers: {},
        body: null,
        finished: false,
        setHeader(name, value) {
            this.headers[String(name).toLowerCase()] = value;
            return this;
        },
        getHeader(name) {
            return this.headers[String(name).toLowerCase()];
        },
        end(chunk) {
            this.body = chunk ? JSON.parse(chunk) : null;
            this.finished = true;
            return this;
        },
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            this.finished = true;
            return this;
        },
    };
}

/**
 * Minimal stand-in for a Node request. `body` is a raw JSON string delivered as a
 * stream, which is what readJson() reads when req.body has not been parsed.
 */
export function createMockRequest({
    method = 'GET',
    url = '/',
    headers = {},
    query,
    body,
} = {}) {
    const stream = body === undefined ? Readable.from([]) : Readable.from([Buffer.from(body)]);
    return Object.assign(stream, {
        method,
        url,
        headers: { 'x-forwarded-for': '203.0.113.10', ...headers },
        socket: { remoteAddress: '203.0.113.10' },
        ...(query ? { query } : {}),
    });
}

/** A chainable Supabase query stub that resolves to `result` when awaited. */
export function queryBuilder(result) {
    const builder = {
        select() {
            return builder;
        },
        insert() {
            return builder;
        },
        update() {
            return builder;
        },
        eq() {
            return builder;
        },
        ilike() {
            return builder;
        },
        order() {
            return builder;
        },
        limit() {
            return builder;
        },
        maybeSingle() {
            return Promise.resolve(result);
        },
        then(resolve, reject) {
            return Promise.resolve(result).then(resolve, reject);
        },
    };
    return builder;
}

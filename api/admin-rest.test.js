import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockRequest, createMockResponse } from './_lib/testUtils.js';

const mocks = vi.hoisted(() => ({ requireUser: vi.fn() }));

vi.mock('./_lib/auth.js', () => ({ requireUser: mocks.requireUser }));

process.env.SUPABASE_URL = 'https://project.supabase.test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-key';
process.env.ADMIN_EMAILS = 'owner@example.com, second@example.com';

const { default: handler } = await import('./admin-rest.js');
const { resetRateLimits } = await import('./_lib/rateLimit.js');
const { HttpError } = await import('./_lib/http.js');

const realFetch = globalThis.fetch;
let upstream;

/**
 * Vercel delivers the rewritten request as `?path=<path>` plus the original query
 * parameters, so the tests build the same shape.
 */
function call({ path, query = {}, method = 'GET', body, prefer } = {}) {
    const res = createMockResponse();
    const req = createMockRequest({
        method,
        body,
        headers: prefer ? { prefer } : {},
        query: { ...(path === undefined ? {} : { path }), ...query },
    });
    return handler(req, res).then(() => res);
}

function upstreamJson(payload, { status = 200, headers = {} } = {}) {
    upstream.mockResolvedValue(
        new Response(JSON.stringify(payload), {
            status,
            headers: { 'content-type': 'application/json', ...headers },
        })
    );
}

function lastUpstreamUrl() {
    return new URL(upstream.mock.calls[0][0]);
}

beforeEach(() => {
    mocks.requireUser.mockReset();
    mocks.requireUser.mockResolvedValue({ id: 'u1', email: 'owner@example.com', token: 'jwt' });
    resetRateLimits();
    process.env.ADMIN_EMAILS = 'owner@example.com, second@example.com';

    upstream = vi.fn();
    globalThis.fetch = upstream;
    upstreamJson([{ id: 1 }]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
    globalThis.fetch = realFetch;
    vi.restoreAllMocks();
});

describe('admin access', () => {
    it('answers 401 without a valid session', async () => {
        mocks.requireUser.mockRejectedValue(new HttpError(401, 'unauthorised', 'Please sign in again.'));

        const res = await call({ path: 'rest/v1/companies' });

        expect(res.statusCode).toBe(401);
        expect(upstream).not.toHaveBeenCalled();
    });

    it('refuses an account that is not on ADMIN_EMAILS', async () => {
        mocks.requireUser.mockResolvedValue({ id: 'u2', email: 'stranger@example.com', token: 'jwt' });

        const res = await call({ path: 'rest/v1/companies' });

        expect(res.statusCode).toBe(403);
        expect(res.body.error.code).toBe('not_admin');
        expect(upstream).not.toHaveBeenCalled();
    });

    it('accepts a second allowed account', async () => {
        mocks.requireUser.mockResolvedValue({ id: 'u2', email: 'second@example.com', token: 'jwt' });

        const res = await call({ path: 'rest/v1/charges' });

        expect(res.statusCode).toBe(200);
        expect(upstream).toHaveBeenCalled();
    });

    it('refuses everything when ADMIN_EMAILS is not set', async () => {
        delete process.env.ADMIN_EMAILS;

        const res = await call({ path: 'rest/v1/companies' });

        expect(res.statusCode).toBe(503);
        expect(res.body.error.code).toBe('admin_not_configured');
        expect(upstream).not.toHaveBeenCalled();
    });

    it('answers the "may I?" question on an empty path', async () => {
        const res = await call({});

        expect(res.statusCode).toBe(200);
        expect(res.body).toEqual({ ok: true, email: 'owner@example.com' });
        expect(upstream).not.toHaveBeenCalled();
    });
});

describe('admin routing', () => {
    it('only allows GET, POST, PATCH and DELETE', async () => {
        const res = await call({ path: 'rest/v1/companies', method: 'PUT' });

        expect(res.statusCode).toBe(405);
        expect(res.getHeader('allow')).toBe('GET, POST, PATCH, DELETE');
    });

    it.each([
        ['rest/v1/secrets', {}],
        ['rest/v1/companies/id=eq.1', {}],
        ['rest/v1/rpc/delete_everything', {}],
        ['../rest/v1/companies', {}],
    ])('blocks %s', async (path, query) => {
        const res = await call({ path, query });

        expect(res.statusCode).toBe(400);
        expect(res.body.error.code).toBe('unsupported_path');
        expect(upstream).not.toHaveBeenCalled();
    });

    it('refuses an embedded select, which could read another table', async () => {
        const res = await call({ path: 'rest/v1/companies', query: { select: '*,users(*)' } });

        expect(res.statusCode).toBe(400);
        expect(res.body.error.code).toBe('unsupported_query');
        expect(upstream).not.toHaveBeenCalled();
    });

    it('keeps the filters intact', async () => {
        await call({
            path: 'rest/v1/companies',
            query: {
                select: 'id',
                or: '(next_confirmation_statement.gt.2027-01-01,id.gt.5)',
                order: 'id.desc',
                limit: '100',
            },
        });

        const url = lastUpstreamUrl();
        expect(url.pathname).toBe('/rest/v1/companies');
        expect(url.searchParams.get('select')).toBe('id');
        expect(url.searchParams.get('or')).toBe('(next_confirmation_statement.gt.2027-01-01,id.gt.5)');
        expect(url.searchParams.get('order')).toBe('id.desc');
        expect(url.searchParams.get('limit')).toBe('100');
    });

    it('accepts the plain table path too', async () => {
        await call({ path: 'cost', query: { select: '*', order: 'id.asc' } });

        const url = lastUpstreamUrl();
        expect(url.pathname).toBe('/rest/v1/cost');
        expect(url.searchParams.get('order')).toBe('id.asc');
    });
});

describe('admin forwarding', () => {
    it('uses the service role and forwards Prefer', async () => {
        await call({ path: 'rest/v1/charges', prefer: 'return=representation,count=exact' });

        const [, init] = upstream.mock.calls[0];
        expect(init.headers.apikey).toBe('service-role-key');
        expect(init.headers.Authorization).toBe('Bearer service-role-key');
        expect(init.headers.Prefer).toBe('return=representation,count=exact');
    });

    it('passes the method and body through', async () => {
        upstreamJson([{ id: 9 }], { status: 201 });

        const res = await call({
            path: 'rest/v1/charges',
            method: 'POST',
            body: JSON.stringify({ description: 'Confirmation statement', fee: 75 }),
        });

        const [, init] = upstream.mock.calls[0];
        expect(init.method).toBe('POST');
        expect(JSON.parse(init.body)).toEqual({ description: 'Confirmation statement', fee: 75 });
        expect(res.statusCode).toBe(201);
    });

    it('does not send a body on DELETE', async () => {
        await call({ path: 'rest/v1/cost', query: { id: 'eq.3' }, method: 'DELETE' });

        const [, init] = upstream.mock.calls[0];
        expect(init.method).toBe('DELETE');
        expect(init.body).toBeUndefined();
    });

    it('forwards Content-Range so the admin can count rows', async () => {
        upstreamJson([{ id: 1 }], { headers: { 'content-range': '0-0/1234' } });

        const res = await call({ path: 'rest/v1/companies', query: { select: 'id' } });

        expect(res.getHeader('content-range')).toBe('0-0/1234');
        expect(res.body).toEqual([{ id: 1 }]);
    });

    it('passes an upstream error status through', async () => {
        upstreamJson({ message: 'relation does not exist' }, { status: 404 });

        const res = await call({ path: 'rest/v1/charges' });

        expect(res.statusCode).toBe(404);
    });

    it('rate limits a burst from one IP', async () => {
        for (let i = 0; i < 120; i += 1) {
            await call({ path: 'rest/v1/companies' });
        }
        const blocked = await call({ path: 'rest/v1/companies' });

        expect(blocked.statusCode).toBe(429);
    });
});

describe('users and password_hash', () => {
    it('never returns the legacy password column', async () => {
        upstreamJson([
            { id: 1, email: 'a@example.com', password_hash: 'deadbeef' },
            { id: 2, email: 'b@example.com', password_hash: 'cafebabe' },
        ]);

        const res = await call({ path: 'rest/v1/users', query: { select: '*' } });

        expect(res.statusCode).toBe(200);
        expect(res.body).toEqual([
            { id: 1, email: 'a@example.com' },
            { id: 2, email: 'b@example.com' },
        ]);
        expect(JSON.stringify(res.body)).not.toContain('password_hash');
    });

    it('strips the column from a single-row response too', async () => {
        upstreamJson({ id: 1, email: 'a@example.com', password_hash: 'deadbeef' });

        const res = await call({ path: 'rest/v1/users', method: 'PATCH', body: '{}' });

        expect(res.body).toEqual({ id: 1, email: 'a@example.com' });
    });
});

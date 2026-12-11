import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockRequest, createMockResponse } from './_lib/testUtils.js';

const mocks = vi.hoisted(() => ({ chGet: vi.fn() }));

vi.mock('./_lib/ch.js', () => ({
    chGet: mocks.chGet,
    CompaniesHouseError: class CompaniesHouseError extends Error {
        constructor(status, message) {
            super(message);
            this.name = 'CompaniesHouseError';
            this.status = status;
        }
    },
}));

const { default: handler } = await import('./ch-proxy.js');
const { resetRateLimits } = await import('./_lib/rateLimit.js');

const CACHE = 'public, s-maxage=300, stale-while-revalidate=600';

function call({ path, query = {}, method = 'GET', ip = '203.0.113.10' } = {}) {
    const res = createMockResponse();
    const req = createMockRequest({
        method,
        headers: { 'x-forwarded-for': ip },
        query: path === undefined ? query : { ...query, path },
    });
    return handler(req, res).then(() => res);
}

beforeEach(() => {
    mocks.chGet.mockReset();
    mocks.chGet.mockResolvedValue({ company_name: 'Example Trading Ltd' });
    resetRateLimits();
});

describe('ch-proxy allowlist', () => {
    it('only answers GET', async () => {
        const res = await call({ path: 'company/12345678', method: 'POST' });

        expect(res.statusCode).toBe(405);
        expect(res.getHeader('allow')).toBe('GET');
        expect(mocks.chGet).not.toHaveBeenCalled();
    });

    it.each([
        ['company/12345678', 'company/12345678'],
        ['company/12345678/officers', 'company/12345678/officers'],
        [
            'company/12345678/persons-with-significant-control',
            'company/12345678/persons-with-significant-control',
        ],
        ['company/12345678/filing-history', 'company/12345678/filing-history'],
    ])('allows %s', async (path, expected) => {
        const res = await call({ path });

        expect(res.statusCode).toBe(200);
        expect(mocks.chGet).toHaveBeenCalledWith(expected, {});
        expect(res.getHeader('cache-control')).toBe(CACHE);
        expect(res.body).toEqual({ company_name: 'Example Trading Ltd' });
    });

    it.each([
        'company/12345678/charges',
        'company/12345678/officers/extra',
        'search/officers',
        'document/abc',
        '../../etc/passwd',
        'company/12%2F34',
        '',
    ])('blocks %s', async (path) => {
        const res = await call({ path });

        expect(res.statusCode).toBe(404);
        expect(res.body.error.code).toBe('unsupported_path');
        expect(mocks.chGet).not.toHaveBeenCalled();
    });

    it('rejects a company number that is not eight characters', async () => {
        const res = await call({ path: 'company/ABCDEFGHI' });

        expect(res.statusCode).toBe(400);
        expect(res.body.error.code).toBe('invalid_company_number');
        expect(mocks.chGet).not.toHaveBeenCalled();
    });

    it('normalises a company number before asking Companies House', async () => {
        await call({ path: 'company/sc123456' });

        expect(mocks.chGet).toHaveBeenCalledWith('company/SC123456', {});
    });
});

describe('ch-proxy search', () => {
    it('passes q and a clamped items_per_page', async () => {
        const res = await call({
            path: 'search/companies',
            query: { q: 'example', items_per_page: '50' },
        });

        expect(res.statusCode).toBe(200);
        expect(mocks.chGet).toHaveBeenCalledWith('search/companies', {
            q: 'example',
            items_per_page: 10,
        });
    });

    it('requires a query', async () => {
        const res = await call({ path: 'search/companies' });

        expect(res.statusCode).toBe(400);
        expect(res.body.error.code).toBe('missing_query');
    });

    it('rejects a query longer than 100 characters', async () => {
        const res = await call({ path: 'search/companies', query: { q: 'x'.repeat(101) } });

        expect(res.statusCode).toBe(400);
        expect(res.body.error.code).toBe('query_too_long');
        expect(mocks.chGet).not.toHaveBeenCalled();
    });
});

describe('ch-proxy upstream failures', () => {
    it('turns a 404 into a friendly not-found', async () => {
        const { CompaniesHouseError } = await import('./_lib/ch.js');
        mocks.chGet.mockRejectedValue(new CompaniesHouseError(404, 'not found'));

        const res = await call({ path: 'company/12345678' });

        expect(res.statusCode).toBe(404);
        expect(res.body.error.code).toBe('company_not_found');
    });

    it('turns an upstream error into a 502 without leaking it', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const { CompaniesHouseError } = await import('./_lib/ch.js');
        mocks.chGet.mockRejectedValue(new CompaniesHouseError(503, 'service unavailable'));

        const res = await call({ path: 'company/12345678' });

        expect(res.statusCode).toBe(502);
        expect(res.body.error.code).toBe('companies_house_unavailable');
        expect(JSON.stringify(res.body)).not.toContain('503');
    });
});

describe('ch-proxy rate limit', () => {
    it('stops a single IP after 30 requests in the window', async () => {
        for (let i = 0; i < 30; i += 1) {
            const res = await call({ path: 'company/12345678' });
            expect(res.statusCode).toBe(200);
        }

        const blocked = await call({ path: 'company/12345678' });
        expect(blocked.statusCode).toBe(429);
        expect(blocked.body.error.code).toBe('rate_limited');
        expect(Number(blocked.getHeader('retry-after'))).toBeGreaterThan(0);
    });

    it('keeps buckets apart per IP', async () => {
        for (let i = 0; i < 30; i += 1) {
            await call({ path: 'company/12345678', ip: '198.51.100.1' });
        }

        const other = await call({ path: 'company/12345678', ip: '198.51.100.2' });
        expect(other.statusCode).toBe(200);
    });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockRequest, createMockResponse } from './_lib/testUtils.js';

const mocks = vi.hoisted(() => ({ requireUser: vi.fn(), chGet: vi.fn(), from: vi.fn() }));

vi.mock('./_lib/auth.js', () => ({ requireUser: mocks.requireUser }));
vi.mock('./_lib/supabaseAdmin.js', () => ({ supabaseAdmin: () => ({ from: mocks.from }) }));
vi.mock('./_lib/ch.js', () => ({
    chGet: mocks.chGet,
    isNotFound: (error) => error?.status === 404,
    CompaniesHouseError: class CompaniesHouseError extends Error {
        constructor(status, message) {
            super(message);
            this.name = 'CompaniesHouseError';
            this.status = status;
        }
    },
}));

const { default: handler, assessEligibility, pickDirectors, pickPscs } = await import('./portal.js');
const { resetRateLimits } = await import('./_lib/rateLimit.js');
const { HttpError } = await import('./_lib/http.js');
const { CompaniesHouseError } = await import('./_lib/ch.js');

const ACTIVE_LTD = {
    company_number: '12345678',
    company_name: 'Example Trading Ltd',
    company_status: 'active',
    type: 'ltd',
    registered_office_address: { address_line_1: '1 Example Street', locality: 'London' },
    confirmation_statement: { next_made_up_to: '2027-01-01', next_due: '2027-01-15' },
};

/** Supabase stub: `from(table)` returns a chainable builder over the configured result. */
function stubSupabase(tables = {}) {
    const inserts = [];
    mocks.from.mockImplementation((table) => {
        const config = tables[table] ?? { data: [], error: null };
        const builder = {
            select: () => builder,
            insert: (rows) => {
                inserts.push({ table, rows });
                return Promise.resolve({ error: config.insertError ?? null });
            },
            eq: () => builder,
            ilike: () => builder,
            order: () => builder,
            limit: () => builder,
            maybeSingle: () =>
                Promise.resolve({ data: config.data?.[0] ?? null, error: config.error ?? null }),
            then: (resolve, reject) =>
                Promise.resolve({ data: config.data ?? [], error: config.error ?? null }).then(
                    resolve,
                    reject
                ),
        };
        return builder;
    });
    return { inserts };
}

function call({ action, method = 'GET', query = {}, body, headers = {} } = {}) {
    const res = createMockResponse();
    const req = createMockRequest({
        method,
        headers,
        body,
        query: { action, ...query },
    });
    return handler(req, res).then(() => res);
}

beforeEach(() => {
    mocks.requireUser.mockReset();
    mocks.chGet.mockReset();
    mocks.from.mockReset();
    resetRateLimits();

    mocks.requireUser.mockResolvedValue({ id: 'user-1', email: 'director@example.com', token: 'jwt' });
    mocks.chGet.mockResolvedValue(ACTIVE_LTD);
    stubSupabase();
});

describe('portal price', () => {
    it('is public and splits the price from the charges table', async () => {
        stubSupabase({ charges: { data: [{ fee: 75 }] } });

        const res = await call({ action: 'price' });

        expect(res.statusCode).toBe(200);
        expect(res.body.price).toEqual({ statutory: 50, service: 25, total: 75 });
        expect(mocks.requireUser).not.toHaveBeenCalled();
    });

    it('falls back to the published price when the table has no usable row', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        stubSupabase({ charges: { data: [] } });

        const res = await call({ action: 'price' });

        expect(res.statusCode).toBe(200);
        expect(res.body.price.total).toBe(75);
    });

    it('falls back to the published price when the read fails', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        stubSupabase({ charges: { data: null, error: { message: 'relation missing' } } });

        const res = await call({ action: 'price' });

        expect(res.statusCode).toBe(200);
        expect(JSON.stringify(res.body)).not.toContain('relation missing');
    });
});

describe('portal routing', () => {
    it('rejects an unknown action', async () => {
        const res = await call({ action: 'drop-tables' });

        expect(res.statusCode).toBe(404);
        expect(res.body.error.code).toBe('unknown_action');
    });

    it('answers 405 for the wrong method on a guarded action', async () => {
        const res = await call({ action: 'claim', method: 'GET' });

        expect(res.statusCode).toBe(405);
        expect(res.getHeader('allow')).toBe('POST');
    });
});

describe('portal claim', () => {
    it('returns 401 when there is no valid session', async () => {
        mocks.requireUser.mockRejectedValue(
            new HttpError(401, 'unauthorised', 'Your session has expired. Please sign in again.')
        );

        const res = await call({
            action: 'claim',
            method: 'POST',
            body: JSON.stringify({ company_number: '12345678' }),
        });

        expect(res.statusCode).toBe(401);
        expect(res.body.error.code).toBe('unauthorised');
        expect(mocks.chGet).not.toHaveBeenCalled();
    });

    it('rejects a malformed company number before calling Companies House', async () => {
        const res = await call({
            action: 'claim',
            method: 'POST',
            body: JSON.stringify({ company_number: 'nope' }),
        });

        expect(res.statusCode).toBe(400);
        expect(res.body.error.code).toBe('invalid_company_number');
        expect(mocks.chGet).not.toHaveBeenCalled();
    });

    it('creates the users row for the signed-in email and reports eligibility', async () => {
        const { inserts } = stubSupabase({ users: { data: [] } });

        const res = await call({
            action: 'claim',
            method: 'POST',
            body: JSON.stringify({ company_number: '12345678' }),
        });

        expect(res.statusCode).toBe(200);
        expect(res.body.eligibility).toMatchObject({ eligible: true, company_status: 'active', type: 'ltd' });
        expect(res.body.company).toEqual({
            company_number: '12345678',
            company_name: 'Example Trading Ltd',
        });
        expect(inserts).toHaveLength(1);
        expect(inserts[0].table).toBe('users');
        expect(inserts[0].rows).toEqual([
            { company_number: '12345678', email: 'director@example.com' },
        ]);
        // The legacy password column must never be written.
        expect(JSON.stringify(inserts[0].rows)).not.toContain('password');
    });

    it('does not insert a second row when the account already exists', async () => {
        const { inserts } = stubSupabase({ users: { data: [{ id: 7 }] } });

        await call({
            action: 'claim',
            method: 'POST',
            body: JSON.stringify({ company_number: '12345678' }),
        });

        expect(inserts).toHaveLength(0);
    });

    it('returns a friendly 404 when Companies House does not know the company', async () => {
        mocks.chGet.mockRejectedValue(new CompaniesHouseError(404, 'not found'));

        const res = await call({
            action: 'claim',
            method: 'POST',
            body: JSON.stringify({ company_number: '12345678' }),
        });

        expect(res.statusCode).toBe(404);
        expect(res.body.error.code).toBe('company_not_found');
    });

    it('reports an inactive company as ineligible but still claims it', async () => {
        mocks.chGet.mockResolvedValue({ ...ACTIVE_LTD, company_status: 'dissolved' });

        const res = await call({
            action: 'claim',
            method: 'POST',
            body: JSON.stringify({ company_number: '12345678' }),
        });

        expect(res.statusCode).toBe(200);
        expect(res.body.eligibility.eligible).toBe(false);
        expect(res.body.eligibility.reasons[0]).toContain('dissolved');
    });
});

describe('portal profile', () => {
    it('returns 403 when the account has not claimed the company', async () => {
        stubSupabase({ users: { data: [] } });

        const res = await call({ action: 'profile', query: { company_number: '12345678' } });

        expect(res.statusCode).toBe(403);
        expect(res.body.error.code).toBe('not_linked');
        expect(mocks.chGet).not.toHaveBeenCalled();
    });

    it('returns the register data and the caller’s own email', async () => {
        stubSupabase({
            users: { data: [{ id: 1 }] },
            charges: { data: [{ fee: 75 }] },
            confirmation_statements: { data: [{ id: 'filing-1', status: 'filed' }] },
        });

        mocks.chGet.mockImplementation(async (path) => {
            if (path.endsWith('/officers')) {
                return {
                    items: [
                        { name: 'SMITH, Jane', officer_role: 'director', appointed_on: '2020-01-01' },
                        { name: 'OLD, John', officer_role: 'director', resigned_on: '2021-01-01' },
                        { name: 'SMITH, Jane', officer_role: 'secretary' },
                    ],
                };
            }
            if (path.endsWith('/persons-with-significant-control')) {
                return { items: [{ name: 'Jane Smith', kind: 'individual-person-with-significant-control' }] };
            }
            if (path.endsWith('/filing-history')) {
                return {
                    items: [
                        { category: 'confirmation-statement', date: '2026-01-02' },
                        { category: 'accounts', date: '2025-12-01' },
                    ],
                };
            }
            return ACTIVE_LTD;
        });

        const res = await call({ action: 'profile', query: { company_number: '12345678' } });

        expect(res.statusCode).toBe(200);
        expect(res.body.user).toEqual({ email: 'director@example.com' });
        expect(res.body.company.company_number).toBe('12345678');
        expect(res.body.directors).toHaveLength(1);
        expect(res.body.pscs).toHaveLength(1);
        expect(res.body.filingHistory).toEqual([{ category: 'confirmation-statement', date: '2026-01-02' }]);
        expect(res.body.filings).toEqual([{ id: 'filing-1', status: 'filed' }]);
        expect(res.body.price.total).toBe(75);
        expect(res.body.orders).toEqual([]);
        // The caller sees their own address once, and no scraped lead address anywhere.
        expect(JSON.stringify(res.body).match(/director@example\.com/g)).toHaveLength(1);
        expect(res.body.company.email).toBeUndefined();
    });
});

describe('assessEligibility', () => {
    it('accepts an active private limited company', () => {
        expect(assessEligibility(ACTIVE_LTD)).toMatchObject({ eligible: true, reasons: [] });
    });

    it('rejects a company that is not active', () => {
        const result = assessEligibility({ ...ACTIVE_LTD, company_status: 'liquidation' });
        expect(result.eligible).toBe(false);
        expect(result.reasons.join(' ')).toContain('liquidation');
    });

    it('rejects a company type we do not file for', () => {
        const result = assessEligibility({ ...ACTIVE_LTD, type: 'plc' });
        expect(result.eligible).toBe(false);
        expect(result.reasons.join(' ')).toContain('LTD');
    });
});

describe('pickDirectors', () => {
    it('keeps current directors only and passes verification details through as a hint', () => {
        const directors = pickDirectors({
            items: [
                {
                    name: 'DOE, Jane',
                    officer_role: 'director',
                    identity_verification_details: { appointment_verification_start_on: '2025-11-01' },
                },
                { name: 'ROE, John', officer_role: 'director', resigned_on: '2024-01-01' },
                { name: 'POE, Ann', officer_role: 'company-secretary' },
            ],
        });

        expect(directors).toHaveLength(1);
        expect(directors[0].name).toBe('DOE, Jane');
        expect(directors[0].identity_verification_details).toEqual({
            appointment_verification_start_on: '2025-11-01',
        });
    });

    it('survives a missing officers response', () => {
        expect(pickDirectors(null)).toEqual([]);
    });
});

describe('pickPscs', () => {
    it('drops ceased PSCs', () => {
        const pscs = pickPscs({
            items: [{ name: 'Jane Smith' }, { name: 'Gone Away', ceased_on: '2024-01-01' }],
        });
        expect(pscs).toHaveLength(1);
        expect(pscs[0].name).toBe('Jane Smith');
    });
});

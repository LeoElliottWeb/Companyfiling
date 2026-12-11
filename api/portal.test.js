import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockRequest, createMockResponse } from './_lib/testUtils.js';

const mocks = vi.hoisted(() => ({
    requireUser: vi.fn(),
    chGet: vi.fn(),
    from: vi.fn(),
    createSession: vi.fn(),
}));

vi.mock('./_lib/auth.js', () => ({ requireUser: mocks.requireUser }));
vi.mock('./_lib/supabaseAdmin.js', () => ({ supabaseAdmin: () => ({ from: mocks.from }) }));
vi.mock('./_lib/stripe.js', () => ({
    stripeClient: () => ({ checkout: { sessions: { create: mocks.createSession } } }),
    siteUrl: () => 'https://www.example.test',
}));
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
const { BUSINESS } = await import('../src/content/business.js');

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
    const updates = [];
    mocks.from.mockImplementation((table) => {
        const config = tables[table] ?? { data: [], error: null };
        const builder = {
            select: () => builder,
            insert: (rows) => {
                inserts.push({ table, rows });
                return builder;
            },
            update: (patch) => {
                updates.push({ table, patch });
                return builder;
            },
            eq: () => builder,
            ilike: () => builder,
            order: () => builder,
            limit: () => builder,
            single: () =>
                Promise.resolve({
                    data: config.single ?? { id: 'order-1' },
                    error: config.error ?? null,
                }),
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
    return { inserts, updates };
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
    mocks.createSession.mockReset();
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

describe('portal checkout', () => {
    const checkoutBody = JSON.stringify({ company_number: '12345678', amount: 1 });

    beforeEach(() => {
        // Checkout is refused entirely while the filing backend cannot submit.
        BUSINESS.capabilities.filingEnabled = true;
        mocks.createSession.mockResolvedValue({
            id: 'cs_test_123',
            url: 'https://checkout.stripe.test/cs_test_123',
        });
    });

    afterEach(() => {
        BUSINESS.capabilities.filingEnabled = false;
    });

    it('refuses to take payment while filing is disabled', async () => {
        BUSINESS.capabilities.filingEnabled = false;
        stubSupabase({ users: { data: [{ id: 1 }] }, charges: { data: [{ fee: 75 }] } });

        const res = await call({ action: 'checkout', method: 'POST', body: checkoutBody });

        expect(res.statusCode).toBe(503);
        expect(res.body.error.code).toBe('filing_unavailable');
        expect(mocks.createSession).not.toHaveBeenCalled();
    });

    it('charges the server-side price and ignores any amount in the body', async () => {
        const { inserts } = stubSupabase({
            users: { data: [{ id: 1 }] },
            charges: { data: [{ fee: 75 }] },
            cs01_orders: { data: [], single: { id: 'order-42' } },
        });

        const res = await call({ action: 'checkout', method: 'POST', body: checkoutBody });

        expect(res.statusCode).toBe(200);
        expect(res.body).toEqual({
            ok: true,
            url: 'https://checkout.stripe.test/cs_test_123',
            order_id: 'order-42',
        });

        // The order is frozen at the price the server read, in pence.
        expect(inserts).toHaveLength(1);
        expect(inserts[0].table).toBe('cs01_orders');
        expect(inserts[0].rows[0]).toMatchObject({
            company_number: '12345678',
            email: 'director@example.com',
            confirmation_date: '2027-01-01',
            amount_total_pence: 7500,
            statutory_fee_pence: 5000,
            service_fee_pence: 2500,
        });

        const sessionArgs = mocks.createSession.mock.calls[0][0];
        expect(sessionArgs.mode).toBe('payment');
        expect(sessionArgs.currency).toBe('gbp');
        expect(sessionArgs.line_items).toHaveLength(1);
        // £75, not the £0.01 the caller asked for.
        expect(sessionArgs.line_items[0].price_data.unit_amount).toBe(7500);
        expect(sessionArgs.line_items[0].price_data.product_data.name).toContain('12345678');
        expect(sessionArgs.client_reference_id).toBe('order-42');
        expect(sessionArgs.metadata).toEqual({ order_id: 'order-42', company_number: '12345678' });
        expect(sessionArgs.success_url).toContain('/client?company_number=12345678&payment=success');
        expect(sessionArgs.success_url).toContain('{CHECKOUT_SESSION_ID}');
        expect(sessionArgs.cancel_url).toContain('payment=cancelled');
    });

    it('refuses a second payment for a statement that is already paid', async () => {
        stubSupabase({
            users: { data: [{ id: 1 }] },
            charges: { data: [{ fee: 75 }] },
            cs01_orders: {
                data: [{ id: 'order-existing', payment_status: 'paid', filing_status: 'not_submitted' }],
            },
        });

        const res = await call({ action: 'checkout', method: 'POST', body: checkoutBody });

        expect(res.statusCode).toBe(409);
        expect(res.body.error.code).toBe('already_paid');
        expect(mocks.createSession).not.toHaveBeenCalled();
    });

    it('allows a new payment when the paid order was rejected', async () => {
        stubSupabase({
            users: { data: [{ id: 1 }] },
            charges: { data: [{ fee: 75 }] },
            cs01_orders: {
                data: [{ id: 'order-old', payment_status: 'paid', filing_status: 'rejected' }],
                single: { id: 'order-new' },
            },
        });

        const res = await call({ action: 'checkout', method: 'POST', body: checkoutBody });

        expect(res.statusCode).toBe(200);
        expect(res.body.order_id).toBe('order-new');
    });

    it('requires the company to be claimed first', async () => {
        stubSupabase({ users: { data: [] }, charges: { data: [{ fee: 75 }] } });

        const res = await call({ action: 'checkout', method: 'POST', body: checkoutBody });

        expect(res.statusCode).toBe(403);
        expect(mocks.createSession).not.toHaveBeenCalled();
    });

    it('refuses a company that is not eligible', async () => {
        mocks.chGet.mockResolvedValue({ ...ACTIVE_LTD, type: 'plc' });
        stubSupabase({ users: { data: [{ id: 1 }] }, charges: { data: [{ fee: 75 }] } });

        const res = await call({ action: 'checkout', method: 'POST', body: checkoutBody });

        expect(res.statusCode).toBe(409);
        expect(res.body.error.code).toBe('not_eligible');
        expect(mocks.createSession).not.toHaveBeenCalled();
    });

    it('requires a confirmation date from the register', async () => {
        mocks.chGet.mockResolvedValue({ ...ACTIVE_LTD, confirmation_statement: {} });
        stubSupabase({ users: { data: [{ id: 1 }] }, charges: { data: [{ fee: 75 }] } });

        const res = await call({ action: 'checkout', method: 'POST', body: checkoutBody });

        expect(res.statusCode).toBe(409);
        expect(res.body.error.code).toBe('no_confirmation_date');
    });
});

describe('portal file', () => {
    const completeDraft = {
        changed: false,
        directors: { 'SMITH, Jane': { mode: 'already' } },
        registeredEmail: 'filings@example.co.uk',
        registeredEmailConfirmed: true,
        declarations: { lawful: true, s853a: true, authority: true },
    };

    const fileBody = (overrides = {}) =>
        JSON.stringify({
            company_number: '12345678',
            authentication_code: 'AB12CD',
            draft: completeDraft,
            ...overrides,
        });

    const paidOrder = {
        id: 'order-paid',
        payment_status: 'paid',
        filing_status: 'not_submitted',
        confirmation_date: '2027-01-01',
        amount_total_pence: 7500,
    };

    function withRegisterAndOrder(orders = [paidOrder]) {
        mocks.chGet.mockImplementation(async (path) => {
            if (path.endsWith('/officers')) {
                return { items: [{ name: 'SMITH, Jane', officer_role: 'director' }] };
            }
            return ACTIVE_LTD;
        });
        return stubSupabase({
            users: { data: [{ id: 1 }] },
            charges: { data: [{ fee: 75 }] },
            cs01_orders: { data: orders },
        });
    }

    it('refuses to submit without a paid order', async () => {
        withRegisterAndOrder([]);

        const res = await call({ action: 'file', method: 'POST', body: fileBody() });

        expect(res.statusCode).toBe(409);
        expect(res.body.error.code).toBe('not_paid');
    });

    it('rejects an incomplete draft and names the missing tasks', async () => {
        withRegisterAndOrder();

        const res = await call({
            action: 'file',
            method: 'POST',
            body: fileBody({ draft: { changed: null } }),
        });

        expect(res.statusCode).toBe(400);
        expect(res.body.error.code).toBe('incomplete');
        expect(Object.keys(res.body.errors).sort()).toEqual([
            'declarations',
            'details',
            'email',
            'identity',
        ]);
    });

    it('rejects a malformed authentication code before doing anything else', async () => {
        withRegisterAndOrder();

        const res = await call({
            action: 'file',
            method: 'POST',
            body: fileBody({ authentication_code: 'X' }),
        });

        expect(res.statusCode).toBe(400);
        expect(res.body.error.code).toBe('invalid_auth_code');
    });

    it('does not call the filing service while filing is disabled, and logs no codes', async () => {
        withRegisterAndOrder();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const fetchSpy = vi.fn();
        const original = globalThis.fetch;
        globalThis.fetch = fetchSpy;

        try {
            const res = await call({ action: 'file', method: 'POST', body: fileBody() });

            expect(res.statusCode).toBe(503);
            expect(res.body.error.code).toBe('filing_not_enabled');
            expect(fetchSpy).not.toHaveBeenCalled();
        } finally {
            globalThis.fetch = original;
        }

        const logged = warn.mock.calls.flat().join(' ');
        expect(logged).toContain('[redacted]');
        expect(logged).not.toContain('AB12CD');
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

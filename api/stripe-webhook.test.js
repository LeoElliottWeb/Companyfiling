import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockRequest, createMockResponse } from './_lib/testUtils.js';

const mocks = vi.hoisted(() => ({ from: vi.fn() }));

vi.mock('./_lib/supabaseAdmin.js', () => ({ supabaseAdmin: () => ({ from: mocks.from }) }));

// The Stripe SDK verifies signatures locally, so a dummy key is enough and no request
// leaves the machine.
process.env.STRIPE_SECRET_KEY = 'sk_test_dummy_key';
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test_secret';

const { default: handler } = await import('./stripe-webhook.js');
const { stripeClient } = await import('./_lib/stripe.js');

const PAID_SESSION = {
    id: 'cs_test_123',
    object: 'checkout.session',
    payment_status: 'paid',
    amount_total: 7500,
};

function event(type, object) {
    return { id: 'evt_1', object: 'event', type, data: { object } };
}

function signedRequest(payloadEvent, secret = 'whsec_test_secret') {
    const payload = JSON.stringify(payloadEvent);
    const signature = stripeClient().webhooks.generateTestHeaderString({ payload, secret });
    return createMockRequest({
        method: 'POST',
        headers: { 'stripe-signature': signature },
        body: payload,
    });
}

function stubSupabase(tables = {}) {
    const inserts = [];
    const updates = [];
    mocks.from.mockImplementation((table) => {
        const config = tables[table] ?? { data: [], error: null };
        const builder = {
            select: () => builder,
            insert: (rows) => {
                inserts.push({ table, rows });
                return Promise.resolve({ error: config.error ?? null });
            },
            update: (patch) => {
                updates.push({ table, patch });
                return builder;
            },
            eq: () => builder,
            ilike: () => builder,
            limit: () => builder,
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

function send(req) {
    const res = createMockResponse();
    return handler(req, res).then(() => res);
}

beforeEach(() => {
    mocks.from.mockReset();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('signature verification', () => {
    it('rejects a request without a signature', async () => {
        const res = await send(
            createMockRequest({ method: 'POST', body: JSON.stringify(event('checkout.session.completed', PAID_SESSION)) })
        );

        expect(res.statusCode).toBe(400);
        expect(res.body.error.code).toBe('missing_signature');
        expect(mocks.from).not.toHaveBeenCalled();
    });

    it('rejects a body that was not signed by Stripe', async () => {
        stubSupabase();
        const res = await send(signedRequest(event('checkout.session.completed', PAID_SESSION), 'whsec_wrong'));

        expect(res.statusCode).toBe(400);
        expect(res.body.error.code).toBe('invalid_signature');
        expect(mocks.from).not.toHaveBeenCalled();
    });

    it('rejects a body that was changed after signing', async () => {
        stubSupabase();
        const req = signedRequest(event('checkout.session.completed', PAID_SESSION));
        // Re-send the same signature with a different body.
        const tampered = createMockRequest({
            method: 'POST',
            headers: { 'stripe-signature': req.headers['stripe-signature'] },
            body: JSON.stringify(event('checkout.session.completed', { ...PAID_SESSION, amount_total: 1 })),
        });

        const res = await send(tampered);
        expect(res.statusCode).toBe(400);
        expect(mocks.from).not.toHaveBeenCalled();
    });
});

describe('checkout.session.completed', () => {
    it('moves the order to paid and records the revenue once', async () => {
        const { inserts, updates } = stubSupabase({
            cs01_orders: {
                data: [{ id: 'order-1', company_number: '12345678', amount_total_pence: 7500 }],
            },
            cost: { data: [{ charge: 50 }] },
        });

        const res = await send(signedRequest(event('checkout.session.completed', PAID_SESSION)));

        expect(res.statusCode).toBe(200);
        expect(res.body).toEqual({ received: true });
        expect(updates[0].table).toBe('cs01_orders');
        expect(updates[0].patch).toMatchObject({ payment_status: 'paid' });
        expect(updates[0].patch.paid_at).toEqual(expect.any(String));

        expect(inserts).toHaveLength(1);
        expect(inserts[0].table).toBe('transactions');
        expect(inserts[0].rows[0]).toMatchObject({
            company_number: '12345678',
            total_charged: 75,
            cost: 50,
        });
    });

    it('does nothing on a duplicate delivery', async () => {
        // The conditional update matched no row: the order was already paid.
        const { inserts } = stubSupabase({ cs01_orders: { data: [] } });

        const res = await send(signedRequest(event('checkout.session.completed', PAID_SESSION)));

        expect(res.statusCode).toBe(200);
        expect(inserts).toHaveLength(0);
    });

    it('ignores a completed session that is not paid yet', async () => {
        const { inserts, updates } = stubSupabase();

        const res = await send(
            signedRequest(
                event('checkout.session.completed', { ...PAID_SESSION, payment_status: 'unpaid' })
            )
        );

        expect(res.statusCode).toBe(200);
        expect(updates).toHaveLength(0);
        expect(inserts).toHaveLength(0);
    });

    it('handles the delayed-payment success event the same way', async () => {
        const { updates } = stubSupabase({
            cs01_orders: { data: [{ id: 'order-1', company_number: '12345678', amount_total_pence: 7500 }] },
        });

        const res = await send(
            signedRequest(event('checkout.session.async_payment_succeeded', PAID_SESSION))
        );

        expect(res.statusCode).toBe(200);
        expect(updates[0].patch.payment_status).toBe('paid');
    });
});

describe('other events', () => {
    it('marks an abandoned checkout as expired', async () => {
        const { updates } = stubSupabase();

        const res = await send(signedRequest(event('checkout.session.expired', PAID_SESSION)));

        expect(res.statusCode).toBe(200);
        expect(updates[0]).toEqual({ table: 'cs01_orders', patch: { payment_status: 'expired' } });
    });

    it('finds the session for a refunded charge and marks the order refunded', async () => {
        const { updates } = stubSupabase();
        const listSessions = vi
            .spyOn(stripeClient().checkout.sessions, 'list')
            .mockResolvedValue({ data: [{ id: 'cs_test_123' }] });

        const res = await send(
            signedRequest(
                event('charge.refunded', { id: 'ch_1', object: 'charge', payment_intent: 'pi_123' })
            )
        );

        expect(res.statusCode).toBe(200);
        expect(listSessions).toHaveBeenCalledWith({ payment_intent: 'pi_123', limit: 1 });
        expect(updates[0]).toEqual({ table: 'cs01_orders', patch: { payment_status: 'refunded' } });
    });

    it('acknowledges an event it does not care about', async () => {
        const { inserts, updates } = stubSupabase();

        const res = await send(signedRequest(event('customer.created', { id: 'cus_1' })));

        expect(res.statusCode).toBe(200);
        expect(updates).toHaveLength(0);
        expect(inserts).toHaveLength(0);
    });
});

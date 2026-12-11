// Stripe webhook: the only place where an order becomes "paid".
//
// Two rules make this safe:
//   1. the request body is verified against the Stripe signature, byte for byte, so a
//      request that did not come from Stripe cannot change anything;
//   2. the paid transition is a conditional update (pending -> paid). Only when a row
//      actually changed do we write the `transactions` row that the admin revenue
//      figures are built from. A duplicated event changes nothing and inserts nothing.
//
// The browser can therefore never mark an order paid, no matter what query string it
// arrives with.

import { requireEnv } from './_lib/env.js';
import { sendJson } from './_lib/http.js';
import { stripeClient } from './_lib/stripe.js';
import { supabaseAdmin } from './_lib/supabaseAdmin.js';

// Vercel's Node helpers parse a JSON body only when `req.body` is touched, and Stripe
// signs the exact bytes it sent. This function must therefore never read req.body.
export const config = {
    api: { bodyParser: false },
};

export default async function handler(req, res) {
    if (String(req.method || 'GET').toUpperCase() !== 'POST') {
        res.setHeader('Allow', 'POST');
        return sendJson(res, 405, { ok: false, error: { code: 'method_not_allowed' } });
    }

    const signature = req.headers['stripe-signature'];
    if (!signature) {
        return sendJson(res, 400, {
            ok: false,
            error: { code: 'missing_signature', message: 'Missing Stripe signature.' },
        });
    }

    let event;
    try {
        const raw = await readRawBody(req);
        event = stripeClient().webhooks.constructEvent(
            raw,
            signature,
            requireEnv('STRIPE_WEBHOOK_SECRET')
        );
    } catch (error) {
        console.error('[stripe-webhook] signature verification failed:', error?.message || error);
        return sendJson(res, 400, {
            ok: false,
            error: { code: 'invalid_signature', message: 'Invalid signature.' },
        });
    }

    try {
        await handleEvent(event);
    } catch (error) {
        // A 500 asks Stripe to retry, which is safe: every handler is idempotent.
        console.error(`[stripe-webhook] ${event.type} failed:`, error?.message || error);
        return sendJson(res, 500, { ok: false });
    }

    return sendJson(res, 200, { received: true });
}

async function handleEvent(event) {
    switch (event.type) {
        case 'checkout.session.completed':
        case 'checkout.session.async_payment_succeeded':
            return markPaid(event.data.object);
        case 'checkout.session.expired':
            return markExpired(event.data.object);
        case 'charge.refunded':
            return markRefunded(event.data.object);
        default:
            // Everything else is acknowledged and ignored.
            return undefined;
    }
}

/** pending -> paid, once. The transactions row is written only for the row that changed. */
async function markPaid(session) {
    if (session?.payment_status !== 'paid') {
        // A completed session can still be unpaid (delayed payment methods); the
        // async_payment_succeeded event comes later.
        console.log('[stripe-webhook] session not paid yet:', session?.id);
        return;
    }

    const supabase = supabaseAdmin();
    const { data, error } = await supabase
        .from('cs01_orders')
        .update({ payment_status: 'paid', paid_at: new Date().toISOString() })
        .eq('stripe_session_id', session.id)
        .eq('payment_status', 'pending')
        .select('id,company_number,amount_total_pence');

    if (error) throw new Error(`order update failed: ${error.message}`);

    if (!Array.isArray(data) || data.length === 0) {
        // Duplicate delivery, or the order was already refunded/expired.
        console.log('[stripe-webhook] no pending order for session', session.id);
        return;
    }

    await recordTransaction(data[0]);
}

async function recordTransaction(order) {
    const supabase = supabaseAdmin();
    const cost = await readCost(supabase);

    const { error } = await supabase.from('transactions').insert([
        {
            trndate: new Date().toISOString(),
            company_number: order.company_number,
            total_charged: Number(order.amount_total_pence) / 100,
            cost,
        },
    ]);

    if (error) {
        // The customer has paid and the order is recorded; failing the request would
        // only make Stripe retry an update that can no longer match. Shout instead.
        console.error('[stripe-webhook] transactions insert failed:', error.message);
    }
}

/** The cost side of the margin, from the `cost` table. Missing row means 0. */
async function readCost(supabase) {
    const { data, error } = await supabase
        .from('cost')
        .select('charge')
        .ilike('description', '%confirmation%statement%')
        .limit(1);

    if (error) {
        console.warn('[stripe-webhook] cost lookup failed:', error.message);
        return 0;
    }
    const charge = Array.isArray(data) && data[0] ? Number(data[0].charge) : 0;
    return Number.isFinite(charge) ? charge : 0;
}

async function markExpired(session) {
    const { error } = await supabaseAdmin()
        .from('cs01_orders')
        .update({ payment_status: 'expired' })
        .eq('stripe_session_id', session.id)
        .eq('payment_status', 'pending');

    if (error) throw new Error(`expire update failed: ${error.message}`);
}

async function markRefunded(charge) {
    const paymentIntent =
        typeof charge?.payment_intent === 'string' ? charge.payment_intent : charge?.payment_intent?.id;
    if (!paymentIntent) return;

    const sessions = await stripeClient().checkout.sessions.list({
        payment_intent: paymentIntent,
        limit: 1,
    });
    const session = sessions?.data?.[0];
    if (!session?.id) {
        console.warn('[stripe-webhook] no Checkout Session for payment intent', paymentIntent);
        return;
    }

    const { error } = await supabaseAdmin()
        .from('cs01_orders')
        .update({ payment_status: 'refunded' })
        .eq('stripe_session_id', session.id);

    if (error) throw new Error(`refund update failed: ${error.message}`);
}

/** The exact bytes Stripe signed. Never uses req.body. */
async function readRawBody(req) {
    const chunks = [];
    for await (const chunk of req) {
        chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
}

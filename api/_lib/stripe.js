// The single Stripe client used by the server.
//
// The secret key never leaves the server, and no call in this repository takes an
// amount from a request body: prices come from the database or from src/lib/pricing.js.

import Stripe from 'stripe';
import { optionalEnv, requireEnv } from './env.js';

let client = null;

export function stripeClient() {
    if (client) return client;

    // No apiVersion override: the SDK pins the version it was built against, which is
    // the only one its types describe.
    client = new Stripe(requireEnv('STRIPE_SECRET_KEY'), {
        appInfo: { name: 'companyfiling.online', version: '1.0.0' },
        maxNetworkRetries: 2,
    });
    return client;
}

/**
 * The public origin for Checkout return URLs. `SITE_URL` wins so a preview deployment
 * cannot be tricked into sending customers to a spoofed host; the request origin is
 * only a development fallback.
 */
export function siteUrl(req) {
    const configured = optionalEnv('SITE_URL');
    if (configured) return configured.replace(/\/+$/, '');

    const host = req?.headers?.host;
    if (host) {
        const proto = req.headers['x-forwarded-proto'] || 'https';
        return `${proto}://${host}`;
    }
    return 'https://www.companyfiling.online';
}

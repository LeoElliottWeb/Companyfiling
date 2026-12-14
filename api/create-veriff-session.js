// Creates a Veriff InContext SDK session from the server.
//
// The old Supabase edge function of the same name was tied to a Veriff
// integration key that is no longer active (Veriff error 1804). This endpoint
// uses the server-side credentials on Vercel instead:
//
//   VERIFF_API_KEY       - the integration's API key (X-AUTH-CLIENT)
//   VERIFF_SHARED_SECRET - optional shared secret (X-HMAC-SIGNATURE)
//   VERIFF_API_BASE      - optional override, default https://stationapi.veriff.com

import crypto from 'node:crypto';

const veriffApiKey =
    process.env.VERIFF_API_KEY ||
    process.env.VERIFF_PUBLIC_API_KEY ||
    process.env.VERIFF_API_TOKEN;
const veriffSharedSecret =
    process.env.VERIFF_SHARED_SECRET || process.env.VERIFF_API_SECRET || '';
const veriffApiBase = String(process.env.VERIFF_API_BASE || 'https://stationapi.veriff.com')
    .trim()
    .replace(/\/+$/, '');

export default async function handler(req, res) {
    if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return res.status(405).json({ error: 'Method not allowed' });
    }

    if (!veriffApiKey) {
        return res.status(503).json({
            code: 'veriff_not_configured',
            error: 'Veriff session creation is not configured on this server (missing VERIFF_API_KEY).',
        });
    }

    try {
        const body = req.body || {};
        const companyNumber = String(body.company_number || '').trim().toUpperCase();
        const directorName = String(body.director_name || '').trim();
        const nameParts = directorName.split(/\s+/).filter(Boolean);
        const firstName =
            String(body.first_name || '').trim() || nameParts[0] || '';
        const lastName =
            String(body.last_name || '').trim() ||
            (nameParts.length > 1 ? nameParts.slice(1).join(' ') : directorName);
        const email = String(body.email || '').trim();
        const callback =
            String(body.callback_url || process.env.SITE_URL || '').trim() ||
            'https://www.companyfiling.online/client';

        if (!companyNumber || !directorName || !firstName || !lastName) {
            return res.status(400).json({
                error: 'company_number, director_name, first_name and last_name are required.',
            });
        }

        const verification = {
            callback,
            person: {
                firstName,
                lastName,
                ...(email ? { email } : {}),
            },
            vendorData: `${companyNumber}:${directorName}`.slice(0, 1000),
        };

        const payload = JSON.stringify({ verification });
        const headers = {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-AUTH-CLIENT': veriffApiKey,
        };
        if (veriffSharedSecret) {
            headers['X-HMAC-SIGNATURE'] = crypto
                .createHmac('sha256', veriffSharedSecret)
                .update(payload)
                .digest('hex');
        }

        const upstream = await fetch(`${veriffApiBase}/v1/sessions`, {
            method: 'POST',
            headers,
            body: payload,
        });

        const data = await upstream.json().catch(() => null);

        if (!upstream.ok || data?.status === 'fail') {
            const message =
                data?.message || `Veriff session creation failed (${upstream.status}).`;
            console.error('Veriff session creation failed:', upstream.status, data?.code, message);
            return res.status(upstream.status === 401 ? 401 : 502).json({
                error: message,
                veriff_code: data?.code || null,
            });
        }

        const verificationResult = data?.verification || {};
        if (!verificationResult.url) {
            return res.status(502).json({
                error: 'Veriff did not return a verification URL.',
            });
        }

        return res.status(200).json({
            url: verificationResult.url,
            sessionId: verificationResult.id || null,
            status: verificationResult.status || null,
        });
    } catch (err) {
        console.error('create-veriff-session API error:', err);
        return res.status(500).json({ error: err.message || 'Internal server error' });
    }
}

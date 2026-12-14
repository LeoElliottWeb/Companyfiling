// Server-side bridge for the `director_verifications` table.
//
// The browser must not talk to this table directly: the anon/publishable key
// has no privileges on it anymore (the table is locked down), so every read
// and write has to go through this function, which uses the service role key
// from the Vercel environment. Same pattern as api/start-filing.js.

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY;

const COMPANY_NUMBER_PATTERN = /^[A-Z0-9]{6,8}$/;
const ALLOWED_STATUS = new Set([
    'submitted',
    'approved',
    'verified',
    'declined',
    'resubmission_requested',
    'expired',
    'abandoned',
]);

function restHeaders(extra = {}) {
    return {
        apikey: supabaseKey,
        Authorization: `Bearer ${supabaseKey}`,
        'Content-Type': 'application/json',
        ...extra,
    };
}

export default async function handler(req, res) {
    if (req.method !== 'GET' && req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return res.status(405).json({ error: 'Method not allowed' });
    }

    if (!supabaseUrl || !supabaseKey) {
        return res.status(500).json({
            error: 'Supabase environment variables are not configured on Vercel.',
        });
    }

    try {
        if (req.method === 'GET') {
            const companyNumber = String(req.query?.company_number || '')
                .trim()
                .toUpperCase();

            if (!COMPANY_NUMBER_PATTERN.test(companyNumber)) {
                return res.status(400).json({ error: 'A valid company_number is required.' });
            }

            const url =
                `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/director_verifications` +
                `?company_number=eq.${encodeURIComponent(companyNumber)}` +
                '&select=*&order=updated_at.desc';

            const upstream = await fetch(url, {
                method: 'GET',
                headers: restHeaders(),
            });

            const data = await upstream.json().catch(() => null);
            if (!upstream.ok) {
                console.error('director_verifications read failed:', upstream.status, data);
                return res.status(upstream.status).json({
                    error: data?.message || 'Could not load identity verification statuses.',
                });
            }

            return res.status(200).json(Array.isArray(data) ? data : []);
        }

        // POST: upsert one verification result keyed by Veriff session id.
        const body = req.body || {};
        const sessionId = String(body.session_id || '').trim();
        const companyNumber = String(body.company_number || '').trim().toUpperCase();
        const directorName = String(body.director_name || '').trim();
        const status = String(body.status || '').trim().toLowerCase();

        if (!sessionId || !companyNumber || !directorName) {
            return res.status(400).json({
                error: 'session_id, company_number and director_name are required.',
            });
        }
        if (!COMPANY_NUMBER_PATTERN.test(companyNumber)) {
            return res.status(400).json({ error: 'A valid company_number is required.' });
        }
        if (!ALLOWED_STATUS.has(status)) {
            return res.status(400).json({ error: 'Unknown verification status.' });
        }

        const url = `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/director_verifications?on_conflict=session_id`;
        const upstream = await fetch(url, {
            method: 'POST',
            headers: restHeaders({
                Prefer: 'resolution=merge-duplicates,return=representation',
            }),
            body: JSON.stringify({
                session_id: sessionId,
                company_number: companyNumber,
                director_name: directorName,
                status,
                updated_at: new Date().toISOString(),
            }),
        });

        const data = await upstream.json().catch(() => null);
        if (!upstream.ok) {
            console.error('director_verifications write failed:', upstream.status, data);
            return res.status(upstream.status).json({
                error: data?.message || 'Could not save identity verification status.',
            });
        }

        return res.status(200).json({ ok: true, record: Array.isArray(data) ? data[0] || null : data });
    } catch (err) {
        console.error('director-verifications API error:', err);
        return res.status(500).json({ error: err.message || 'Internal server error' });
    }
}

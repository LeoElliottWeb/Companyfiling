// Start a filing: turn whatever the visitor typed (a company name, or a company
// number) and their email into a link to the client portal.
//
// This endpoint is public, so it is rate limited, its answers are deliberately vague,
// and no database message is ever passed back to the caller.

import { chGet } from './_lib/ch.js';
import { optionalEnv } from './_lib/env.js';
import { getClientIp, readJson, sendJson } from './_lib/http.js';
import { enforceRateLimit } from './_lib/rateLimit.js';
import { supabaseAdmin } from './_lib/supabaseAdmin.js';
import { isEmail } from './_lib/validate.js';
import { isValidCompanyNumber, normaliseCompanyNumber } from '../src/lib/companyNumber.js';

const GENERIC_ERROR = 'Something went wrong on our side. Please try again in a moment.';

export default async function handler(req, res) {
    if (String(req.method || 'GET').toUpperCase() !== 'POST') {
        res.setHeader('Allow', 'POST');
        return sendJson(res, 405, { error: 'Method not allowed' });
    }

    try {
        enforceRateLimit(req, res, { route: 'start-filing', limit: 5 });

        const body = await readJson(req);
        const cleanInput = String(body?.companyInput || '').trim();
        const cleanEmail = String(body?.email || '').trim().toLowerCase();

        if (!cleanInput || !cleanEmail) {
            return sendJson(res, 400, {
                error: 'Company number or name, and an email address, are required.',
            });
        }
        if (!isEmail(cleanEmail)) {
            return sendJson(res, 400, {
                error: 'That email address does not look right. Please check it.',
            });
        }

        let companyNumber = normaliseCompanyNumber(cleanInput);

        if (!isValidCompanyNumber(companyNumber)) {
            companyNumber = await lookUpCompanyNumber(cleanInput);
            if (!companyNumber) {
                return sendJson(res, 404, {
                    error: `No UK company found matching "${cleanInput}". Try entering the 8-character Companies House number.`,
                });
            }
        }

        await ensureUserRow(companyNumber, cleanEmail);

        const redirectUrl = `https://www.companyfiling.online/client?company_number=${encodeURIComponent(
            companyNumber
        )}&email=${encodeURIComponent(cleanEmail)}`;

        return sendJson(res, 200, {
            success: true,
            company_number: companyNumber,
            email: cleanEmail,
            redirectUrl,
        });
    } catch (error) {
        if (error?.code === 'rate_limited') {
            console.warn('[start-filing] rate limited a request from', getClientIp(req));
            return sendJson(res, 429, { error: error.message });
        }
        console.error('[start-filing] unhandled error:', error?.message || error);
        return sendJson(res, 500, { error: GENERIC_ERROR });
    }
}

/** Ask Companies House for the best match on a typed company name. */
async function lookUpCompanyNumber(query) {
    if (!optionalEnv('COMPANIES_HOUSE_API_KEY')) return '';

    try {
        const result = await chGet('search/companies', { q: query, items_per_page: 1 });
        const match = result?.items?.[0]?.company_number;
        return match ? normaliseCompanyNumber(match) : '';
    } catch (error) {
        console.warn('[start-filing] company search failed:', error?.message || error);
        return '';
    }
}

/**
 * Record (company, email) so the portal can be opened from the link. The table has no
 * unique constraint, so select first and only insert when nothing matches.
 * `password_hash` is legacy and is never written here.
 */
async function ensureUserRow(companyNumber, email) {
    const supabase = supabaseAdmin();

    const { data, error } = await supabase
        .from('users')
        .select('id')
        .eq('company_number', companyNumber)
        .ilike('email', email)
        .maybeSingle();

    if (error) {
        console.error('[start-filing] users select failed:', error.message);
        return;
    }
    if (data) return;

    const { error: insertError } = await supabase
        .from('users')
        .insert([{ company_number: companyNumber, email }]);

    if (insertError) {
        console.error('[start-filing] users insert failed:', insertError.message);
    }
}
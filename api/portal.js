// Everything the signed-in portal needs, on one endpoint: /api/portal?action=...
//
// Actions:
//   price   (GET, public)  the price split, read from the charges table
//   claim   (POST)         link the signed-in email to a company, after checking it
//                          against the register
//   profile (GET)          the register data for a company this account has claimed
//
// Rules that this file exists to enforce:
//   * no action except `price` runs without a valid access token;
//   * the browser is never told an email we hold for somebody else, and never sees
//     anything from `users` other than the caller's own address;
//   * a price never comes from the request. It is read from the database or from the
//     published price in src/lib/pricing.js, and nowhere else.

import { isNotFound, chGet, CompaniesHouseError } from './_lib/ch.js';
import { requireUser } from './_lib/auth.js';
import { allowMethods, fail, handleError, HttpError, readJson, sendJson } from './_lib/http.js';
import { enforceRateLimit } from './_lib/rateLimit.js';
import { requireEnv } from './_lib/env.js';
import { siteUrl, stripeClient } from './_lib/stripe.js';
import { supabaseAdmin } from './_lib/supabaseAdmin.js';
import {
    describeRejection,
    isAccepted,
    isValidAuthCode,
    normaliseAuthCode,
    normalisePersonalCode,
    redactFilingPayload,
    validateSubmission,
} from '../src/lib/cs01.js';
import { COMPANY_NUMBER_PATTERN, normaliseCompanyNumber } from '../src/lib/companyNumber.js';
import { SERVICE_TOTAL_GBP, splitTotal } from '../src/lib/pricing.js';
import { BUSINESS } from '../src/content/business.js';

const CS01_CHARGE_FILTER = '%confirmation%statement%';
const COMPANY_NOT_FOUND = "We couldn't find that company on the Companies House register.";

export default async function handler(req, res) {
    const action = readAction(req);

    try {
        switch (action) {
            case 'price':
                return await handlePrice(req, res);
            case 'claim':
                return await handleClaim(req, res);
            case 'profile':
                return await handleProfile(req, res);
            case 'checkout':
                return await handleCheckout(req, res);
            case 'file':
                return await handleFile(req, res);
            default:
                return fail(res, 404, 'unknown_action', 'That request is not supported.');
        }
    } catch (error) {
        return handleError(res, error);
    }
}

// ─────────────────────────────── price ───────────────────────────────

async function handlePrice(req, res) {
    if (!allowMethods(req, res, ['GET'])) return;
    enforceRateLimit(req, res, { route: 'portal-price', limit: 60 });

    const total = await readPublishedTotal();
    return sendJson(res, 200, { ok: true, price: splitTotal(total) });
}

/**
 * The price comes from the `charges` table, which the owner edits, so the number the
 * site shows is the number the owner set. If the row is missing we fall back to the
 * published price (£75) rather than showing an invented one, and say so in the log.
 */
async function readPublishedTotal() {
    try {
        const { data, error } = await supabaseAdmin()
            .from('charges')
            .select('fee')
            .ilike('description', CS01_CHARGE_FILTER)
            .limit(1);

        if (error) throw new Error(error.message);

        const fee = Array.isArray(data) && data[0] ? Number(data[0].fee) : Number.NaN;
        if (!Number.isFinite(fee) || fee <= 0) {
            console.warn('[portal] no usable charges row for the confirmation statement; using the published price');
            return SERVICE_TOTAL_GBP;
        }
        return fee;
    } catch (error) {
        console.warn('[portal] charges lookup failed, using the published price:', error?.message || error);
        return SERVICE_TOTAL_GBP;
    }
}

// ─────────────────────────────── claim ───────────────────────────────

async function handleClaim(req, res) {
    if (!allowMethods(req, res, ['POST'])) return;
    enforceRateLimit(req, res, { route: 'portal-claim', limit: 10 });

    const user = await requireUser(req);
    const body = await readJson(req);
    const companyNumber = normaliseCompanyNumber(body?.company_number);

    if (!COMPANY_NUMBER_PATTERN.test(companyNumber)) {
        throw new HttpError(400, 'invalid_company_number', 'Enter a company number of 8 characters.');
    }

    const company = await fetchCompany(companyNumber);
    const eligibility = assessEligibility(company);

    await ensureUserRow(companyNumber, user.email);

    return sendJson(res, 200, {
        ok: true,
        eligibility,
        company: {
            company_number: company.company_number,
            company_name: company.company_name,
        },
    });
}

/**
 * Make sure this (company, email) pair exists in `users`, which is what authorises the
 * rest of the portal. The table has no unique constraint, so select first.
 * `password_hash` is never touched: the column is legacy and sign-in no longer uses it.
 */
async function ensureUserRow(companyNumber, email) {
    const supabase = supabaseAdmin();

    const { data, error } = await supabase
        .from('users')
        .select('id')
        .eq('company_number', companyNumber)
        .ilike('email', email)
        .limit(1);

    if (error) {
        console.error('[portal] users lookup failed:', error.message);
        throw new HttpError(500, 'server_error', 'We could not open your account. Please try again.');
    }
    if (Array.isArray(data) && data.length > 0) return data[0].id;

    const { error: insertError } = await supabase
        .from('users')
        .insert([{ company_number: companyNumber, email }]);

    if (insertError) {
        console.error('[portal] users insert failed:', insertError.message);
        throw new HttpError(500, 'server_error', 'We could not open your account. Please try again.');
    }
    return null;
}

// ─────────────────────────────── profile ───────────────────────────────

async function handleProfile(req, res) {
    if (!allowMethods(req, res, ['GET'])) return;
    enforceRateLimit(req, res, { route: 'portal-profile', limit: 60 });

    const user = await requireUser(req);
    const companyNumber = normaliseCompanyNumber(readCompanyNumber(req));

    if (!COMPANY_NUMBER_PATTERN.test(companyNumber)) {
        throw new HttpError(400, 'invalid_company_number', 'Enter a company number of 8 characters.');
    }

    await assertClaimed(companyNumber, user.email);

    const [company, officers, pscs, filingHistory] = await Promise.all([
        fetchCompany(companyNumber),
        fetchOptional(`company/${companyNumber}/officers`),
        fetchOptional(`company/${companyNumber}/persons-with-significant-control`),
        fetchOptional(`company/${companyNumber}/filing-history`),
    ]);

    const [filings, total, orders] = await Promise.all([
        readLegacyFilings(companyNumber),
        readPublishedTotal(),
        readOrders(companyNumber, user.email),
    ]);

    // A submitted order becomes "accepted" when the register has moved on, decided here
    // rather than in the browser.
    const settledOrders = await settleAcceptedOrders(company, orders);

    return sendJson(res, 200, {
        ok: true,
        user: { email: user.email },
        company,
        directors: pickDirectors(officers),
        pscs: pickPscs(pscs),
        filingHistory: pickConfirmationStatements(filingHistory),
        // Transitional: the rows this site itself recorded before the order model
        // existed. Phase 2 reads `orders.filing_status` instead.
        filings,
        price: splitTotal(total),
        eligibility: assessEligibility(company),
        // The caller's own orders for this company. This is the only thing the UI
        // treats as proof of payment.
        orders: settledOrders,
    });
}

/** 403 unless this account has already claimed the company. */
async function assertClaimed(companyNumber, email) {
    const { data, error } = await supabaseAdmin()
        .from('users')
        .select('id')
        .eq('company_number', companyNumber)
        .ilike('email', email)
        .limit(1);

    if (error) {
        console.error('[portal] users lookup failed:', error.message);
        throw new HttpError(500, 'server_error', 'We could not open your account. Please try again.');
    }
    if (!Array.isArray(data) || data.length === 0) {
        throw new HttpError(
            403,
            'not_linked',
            'This account is not linked to that company. Open the portal from your filing link, or contact us.'
        );
    }
}

async function fetchCompany(companyNumber) {
    try {
        return await chGet(`company/${companyNumber}`);
    } catch (error) {
        if (isNotFound(error)) {
            throw new HttpError(404, 'company_not_found', COMPANY_NOT_FOUND);
        }
        console.error('[portal] company lookup failed:', error?.message || error);
        throw new HttpError(
            502,
            'companies_house_unavailable',
            'Companies House is not responding right now. Please try again in a moment.'
        );
    }
}

/** Optional register data: a failure here must not lose the whole profile. */
async function fetchOptional(path) {
    try {
        return await chGet(path);
    } catch (error) {
        if (!(error instanceof CompaniesHouseError)) throw error;
        console.warn(`[portal] optional Companies House read failed (${path}):`, error.message);
        return null;
    }
}

async function readLegacyFilings(companyNumber) {
    try {
        const { data, error } = await supabaseAdmin()
            .from('confirmation_statements')
            .select('*')
            .eq('company_number', companyNumber)
            .order('created_at', { ascending: false })
            .limit(50);

        if (error) throw new Error(error.message);
        return Array.isArray(data) ? data : [];
    } catch (error) {
        console.warn('[portal] confirmation_statements read failed:', error?.message || error);
        return [];
    }
}

/**
 * The caller's orders for a company. The raw rejection reason is staff-only and never
 * leaves the server; Phase 2 maps known reasons to a message instead.
 */
async function readOrders(companyNumber, email) {
    try {
        const { data, error } = await supabaseAdmin()
            .from('cs01_orders')
            .select(
                'id,company_number,confirmation_date,amount_total_pence,payment_status,filing_status,filing_reference,filing_mode,created_at,paid_at,submitted_at,decided_at'
            )
            .eq('company_number', companyNumber)
            .ilike('email', email)
            .order('created_at', { ascending: false })
            .limit(20);

        if (error) throw new Error(error.message);
        return Array.isArray(data) ? data : [];
    } catch (error) {
        // The cs01_orders migration may not be applied yet; the portal still works.
        console.warn('[portal] cs01_orders read failed:', error?.message || error);
        return [];
    }
}

// ─────────────────────────────── checkout ───────────────────────────────

/**
 * Start a Stripe Checkout Session for this company's next confirmation statement.
 *
 * The price is read here, never from the request: the body may name a company and
 * nothing else. Any `amount` a caller sends is ignored, because it is never read.
 */
async function handleCheckout(req, res) {
    if (!allowMethods(req, res, ['POST'])) return;
    enforceRateLimit(req, res, { route: 'portal-checkout', limit: 10 });

    const user = await requireUser(req);
    const body = await readJson(req);
    const companyNumber = normaliseCompanyNumber(body?.company_number);

    if (!COMPANY_NUMBER_PATTERN.test(companyNumber)) {
        throw new HttpError(400, 'invalid_company_number', 'Enter a company number of 8 characters.');
    }

    await assertClaimed(companyNumber, user.email);

    const company = await fetchCompany(companyNumber);
    const eligibility = assessEligibility(company);
    if (!eligibility.eligible) {
        throw new HttpError(
            409,
            'not_eligible',
            eligibility.reasons[0] || 'This company cannot be filed through this service.'
        );
    }

    const confirmationDate = company?.confirmation_statement?.next_made_up_to;
    if (!confirmationDate) {
        throw new HttpError(
            409,
            'no_confirmation_date',
            'Companies House has not given a confirmation date for this company yet.'
        );
    }

    const price = splitTotal(await readPublishedTotal());

    const existing = await findPaidOrder(companyNumber, confirmationDate);
    if (existing) {
        throw new HttpError(
            409,
            'already_paid',
            'This confirmation statement has already been paid for. Open the filing to continue.'
        );
    }

    if (!BUSINESS.capabilities.filingEnabled) {
        // Taking money for a filing we cannot submit would be worse than refusing.
        throw new HttpError(
            503,
            'filing_unavailable',
            'We are not able to submit statements to Companies House at the moment, so we are not taking payment. Please contact us and we will let you know as soon as it is available.'
        );
    }

    const orderId = await createPendingOrder({
        company_number: companyNumber,
        email: user.email,
        confirmation_date: confirmationDate,
        amount_total_pence: Math.round(price.total * 100),
        statutory_fee_pence: Math.round(price.statutory * 100),
        service_fee_pence: Math.round(price.service * 100),
    });

    const session = await createCheckoutSession({
        req,
        orderId,
        company,
        companyNumber,
        price,
        email: user.email,
    });

    const { error: saveError } = await supabaseAdmin()
        .from('cs01_orders')
        .update({ stripe_session_id: session.id })
        .eq('id', orderId);

    if (saveError) {
        console.error('[portal] could not attach the Stripe session to the order:', saveError.message);
    }
    if (!session.url) {
        throw new HttpError(502, 'stripe_unavailable', 'We could not open the payment page. Please try again.', {
            detail: `session ${session.id} has no url`,
        });
    }

    return sendJson(res, 200, { ok: true, url: session.url, order_id: orderId });
}

async function createCheckoutSession({ req, orderId, company, companyNumber, price, email }) {
    const base = siteUrl(req);
    const successUrl = `${base}/client?company_number=${encodeURIComponent(
        companyNumber
    )}&payment=success&session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${base}/client?company_number=${encodeURIComponent(
        companyNumber
    )}&payment=cancelled`;

    try {
        return await stripeClient().checkout.sessions.create({
            mode: 'payment',
            currency: 'gbp',
            customer_email: email,
            client_reference_id: orderId,
            metadata: { order_id: orderId, company_number: companyNumber },
            line_items: [
                {
                    quantity: 1,
                    price_data: {
                        currency: 'gbp',
                        unit_amount: Math.round(price.total * 100),
                        product_data: {
                            name: `Confirmation statement filing: ${company.company_name} (${companyNumber})`,
                        },
                    },
                },
            ],
            success_url: successUrl,
            cancel_url: cancelUrl,
        });
    } catch (error) {
        console.error('[portal] Stripe session creation failed:', error?.message || error);
        throw new HttpError(
            502,
            'stripe_unavailable',
            'We could not open the payment page. Please try again in a moment.'
        );
    }
}

async function createPendingOrder(row) {
    const { data, error } = await supabaseAdmin()
        .from('cs01_orders')
        .insert([row])
        .select('id')
        .single();

    if (error || !data?.id) {
        console.error('[portal] order insert failed:', error?.message || 'no row returned');
        throw new HttpError(500, 'server_error', 'We could not start the payment. Please try again.');
    }
    return data.id;
}

/** An existing paid order for this statement that has not been rejected. */
async function findPaidOrder(companyNumber, confirmationDate) {
    const { data, error } = await supabaseAdmin()
        .from('cs01_orders')
        .select('id,payment_status,filing_status')
        .eq('company_number', companyNumber)
        .eq('confirmation_date', confirmationDate)
        .eq('payment_status', 'paid');

    if (error) {
        console.error('[portal] order lookup failed:', error.message);
        throw new HttpError(500, 'server_error', 'We could not check your order. Please try again.');
    }
    return (data || []).find((order) => order.filing_status !== 'rejected') || null;
}

// ─────────────────────────────── file ───────────────────────────────

/**
 * Submit the statement.
 *
 * Every answer is re-checked against the register here, because the browser's copy of
 * the draft is not evidence of anything. The authentication code and the personal codes
 * are used once: they are never written to the database and never written to the log.
 */
async function handleFile(req, res) {
    if (!allowMethods(req, res, ['POST'])) return;
    enforceRateLimit(req, res, { route: 'portal-file', limit: 10 });

    const user = await requireUser(req);
    const body = await readJson(req, { limit: 65_536 });
    const companyNumber = normaliseCompanyNumber(body?.company_number);

    if (!COMPANY_NUMBER_PATTERN.test(companyNumber)) {
        throw new HttpError(400, 'invalid_company_number', 'Enter a company number of 8 characters.');
    }
    await assertClaimed(companyNumber, user.email);

    const orders = await readOrders(companyNumber, user.email);
    const order = orders.find(
        (row) => row.payment_status === 'paid' && row.filing_status !== 'accepted'
    );
    if (!order) {
        throw new HttpError(
            409,
            'not_paid',
            'We have not received payment for this statement, so there is nothing to submit yet.'
        );
    }

    // Re-read the register: the company name, address, SIC codes and directors must come
    // from Companies House, not from the request.
    const company = await fetchCompany(companyNumber);
    const officers = await fetchOptional(`company/${companyNumber}/officers`);
    const directors = pickDirectors(officers);

    const check = validateSubmission({
        draft: body?.draft,
        directors,
        changesSupported: BUSINESS.capabilities.changesSupported,
    });
    if (!check.ok) {
        return sendJson(res, 400, {
            ok: false,
            error: {
                code: 'incomplete',
                message: 'Some answers are missing. Please complete every task and try again.',
            },
            errors: check.errors,
        });
    }

    const authenticationCode = normaliseAuthCode(body?.authentication_code);
    if (!isValidAuthCode(authenticationCode)) {
        return sendJson(res, 400, {
            ok: false,
            error: {
                code: 'invalid_auth_code',
                message: 'Enter the 6-character company authentication code.',
            },
        });
    }

    const payload = buildFilingPayload({
        body,
        company,
        companyNumber,
        directors,
        order,
        user,
        authenticationCode,
    });

    if (!BUSINESS.capabilities.filingEnabled) {
        // The deployed function ignores the codes and its gateway credentials are
        // rejected (docs/PHASE2_ANSWERS.md). Calling it would produce a rejection after
        // we have taken payment, so refuse and explain instead.
        console.warn(
            '[portal] filing requested while filing is disabled; order',
            order.id,
            JSON.stringify(redactFilingPayload(payload))
        );
        throw new HttpError(
            503,
            'filing_not_enabled',
            'We are still finishing our connection to Companies House. Your payment is recorded, nothing further will be charged, and we will email you as soon as your statement is submitted.'
        );
    }

    const outcome = await submitFiling(payload);

    const { error: updateError } = await supabaseAdmin()
        .from('cs01_orders')
        .update({
            filing_status: outcome.accepted ? 'submitted' : 'rejected',
            filing_reference: outcome.reference || null,
            filing_mode: outcome.mode || null,
            rejection_reason: outcome.accepted ? null : outcome.reason || null,
            submitted_at: new Date().toISOString(),
        })
        .eq('id', order.id);

    if (updateError) {
        console.error('[portal] could not record the filing outcome:', updateError.message);
    }

    if (!outcome.accepted) {
        throw new HttpError(502, 'filing_rejected', describeRejection(outcome.reason));
    }

    return sendJson(res, 200, {
        ok: true,
        filing_status: 'submitted',
        filing_mode: outcome.mode || null,
        filing_reference: outcome.reference || null,
    });
}

/** The exact body `file-confirmation-statement` is documented to accept. */
function buildFilingPayload({ body, company, companyNumber, directors, order, user, authenticationCode }) {
    const draft = body?.draft || {};
    const answers = draft.directors || {};
    const needsDob = BUSINESS.capabilities.requiresDirectorDob;

    return {
        company_number: companyNumber,
        company_name: company.company_name,
        statement_date: company.confirmation_statement?.next_made_up_to,
        email: user.email,
        registered_office_address: company.registered_office_address || null,
        sic_codes: company.sic_codes || [],
        directors: directors.map((director) => {
            const answer = answers[director.name] || {};
            const entry = { name: director.name, role: director.officer_role };

            if (answer.mode === 'already') {
                entry.personal_code_already_provided = true;
            } else {
                entry.personal_code = normalisePersonalCode(answer.code);
            }
            if (needsDob && draft.directorDob?.[director.name]) {
                entry.date_of_birth = draft.directorDob[director.name];
            }
            return entry;
        }),
        // The amount comes from the order, never from the request.
        amount_paid: Number(order.amount_total_pence) / 100,
        authentication_code: authenticationCode,
        registered_email_address: String(draft.registeredEmail || '').trim().toLowerCase(),
        lawful_purpose_statement: Boolean(draft.declarations?.lawful),
        order_id: order.id,
    };
}

/** Call the filing function with the service role and interpret its answer. */
async function submitFiling(payload) {
    const base = requireEnv('SUPABASE_URL').replace(/\/+$/, '');
    const key = requireEnv('SUPABASE_SERVICE_ROLE_KEY');

    const response = await fetch(`${base}/functions/v1/file-confirmation-statement`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${key}`,
            apikey: key,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
        return {
            accepted: false,
            reason: String(result?.error || `The filing service returned ${response.status}.`),
        };
    }

    // Only an explicit acceptance counts as accepted.
    const accepted = result?.accepted === true || result?.status === 'accepted';
    return {
        accepted,
        reference: result?.filing_reference || result?.submission_number || null,
        mode: result?.mode || result?.filing_mode || 'live',
        reason: accepted ? null : String(result?.error || 'Companies House did not accept the statement.'),
    };
}

/** Promote a submitted order to accepted once the register shows the new statement. */
async function settleAcceptedOrders(company, orders) {
    const settled = [];

    for (const order of orders) {
        if (order.filing_status === 'submitted' && isAccepted(company, order)) {
            const { error } = await supabaseAdmin()
                .from('cs01_orders')
                .update({ filing_status: 'accepted', decided_at: new Date().toISOString() })
                .eq('id', order.id);

            if (!error) {
                settled.push({ ...order, filing_status: 'accepted' });
                continue;
            }
            console.warn('[portal] could not mark an order accepted:', error.message);
        }
        settled.push(order);
    }
    return settled;
}

// ─────────────────────────────── shaping ───────────────────────────────

function assessEligibility(company) {
    const reasons = [];
    const status = company?.company_status || null;
    const type = company?.type || null;

    if (status !== 'active') {
        reasons.push(
            `This company's register status is "${status || 'unknown'}", so a confirmation statement cannot be filed here.`
        );
    }
    if (!BUSINESS.eligibleCompanyTypes.includes(type)) {
        const supported = BUSINESS.eligibleCompanyTypes.map((value) => value.toUpperCase()).join(', ');
        reasons.push(`We only file for ${supported} companies at the moment.`);
    }

    return { eligible: reasons.length === 0, company_status: status, type, reasons };
}

function pickDirectors(officers) {
    const items = Array.isArray(officers?.items) ? officers.items : [];
    return items
        .filter((officer) => !officer.resigned_on)
        .filter((officer) => /director/i.test(officer.officer_role || ''))
        .map((officer) => ({
            name: officer.name || '',
            officer_role: officer.officer_role || '',
            appointed_on: officer.appointed_on || null,
            nationality: officer.nationality || null,
            country_of_residence: officer.country_of_residence || null,
            occupation: officer.occupation || null,
            // A hint only: the public register can lag behind what Companies House has
            // actually received, so the customer always confirms it.
            identity_verification_details: officer.identity_verification_details || null,
        }));
}

function pickPscs(pscs) {
    const items = Array.isArray(pscs?.items) ? pscs.items : [];
    return items
        .filter((psc) => !psc.ceased_on)
        .map((psc) => ({
            name: psc.name || '',
            kind: psc.kind || null,
            natures_of_control: Array.isArray(psc.natures_of_control) ? psc.natures_of_control : [],
            notified_on: psc.notified_on || null,
        }));
}

function pickConfirmationStatements(history) {
    const items = Array.isArray(history?.items) ? history.items : [];
    return items.filter((item) => item.category === 'confirmation-statement').slice(0, 10);
}

// ─────────────────────────────── plumbing ───────────────────────────────

function readAction(req) {
    const query = readQuery(req);
    return String(query.action || '').trim().toLowerCase();
}

function readCompanyNumber(req) {
    const query = readQuery(req);
    return query.company_number ?? query.companyNumber ?? '';
}

function readQuery(req) {
    if (req.query && typeof req.query === 'object') return req.query;
    try {
        return Object.fromEntries(new URL(req.url || '/', 'http://localhost').searchParams.entries());
    } catch {
        return {};
    }
}

// Exported for the unit tests.
export { assessEligibility, pickDirectors, pickPscs };

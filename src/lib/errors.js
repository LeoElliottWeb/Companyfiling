// One place that turns a failure into something a customer can act on.
//
// Rules: say what happened, say what to do next, and never show a raw HTTP status, a
// Postgres message or a Stripe string.

const MESSAGES = {
    company_not_found:
        "We couldn't find that company on the Companies House register. Check the number and try again.",
    not_linked:
        'This account is not linked to that company. Open the portal from your filing link, or contact us.',
    invalid_company_number: 'Enter a company number of 8 characters.',
    unauthorised: 'Your session has expired. Please sign in again.',
    not_signed_in: 'Please sign in to continue.',
    rate_limited: 'Too many requests in a short time. Please wait a minute and try again.',
    companies_house_unavailable:
        'We could not reach Companies House. Please try again in a moment.',
    stripe_unavailable: 'We could not open the payment page. Please try again in a moment.',
    already_paid: 'This statement has already been paid for.',
    not_paid: 'We have not received your payment yet. This page updates automatically.',
    not_eligible: 'This company cannot be filed through this service. Contact us and we will help.',
    no_confirmation_date: 'Companies House has not given a confirmation date for this company yet.',
    filing_unavailable:
        'We cannot submit statements to Companies House at the moment, so we are not taking payment.',
    filing_not_enabled:
        'We are still finishing our connection to Companies House. Your payment is recorded and we will email you when the statement is submitted.',
    filing_rejected: 'Companies House did not accept the statement. Check the details and try again.',
    incomplete: 'Some answers are missing. Please complete every task and try again.',
    invalid_auth_code: 'Check the company authentication code and try again.',
    admin_not_configured: 'The admin area is not configured yet.',
    not_admin: 'This account does not have access to the admin area.',
    server_error: 'Something went wrong on our side. Please try again in a moment.',
};

const NETWORK = {
    code: 'network',
    message: 'We could not reach the service. Check your connection and try again.',
};

const UNKNOWN = {
    code: 'unknown',
    message: 'Something went wrong. Please try again, or contact us if it keeps happening.',
};

/**
 * Build a { code, message } pair from an API error body, a fetch failure, or anything
 * else that was thrown. Unknown codes fall back to a neutral message rather than
 * echoing whatever the server said.
 */
export function describeError(error) {
    if (!error) return UNKNOWN;

    // A failed fetch throws a TypeError with no status.
    if (error.name === 'TypeError' && /fetch|network/i.test(String(error.message))) return NETWORK;

    const code = error.code || error.error?.code || '';

    // A code we know: use our own wording, whatever the server said.
    if (code && MESSAGES[code]) return { code, message: MESSAGES[code] };

    // A code we do not know: the server's message could be a Postgres or Stripe string,
    // so it is not shown.
    if (code) return { ...UNKNOWN, code };

    // No code at all: this is one of our own errors, written for the customer.
    const message = error.error?.message || error.message;
    if (message && /[a-z]\s/i.test(message)) return { code: UNKNOWN.code, message };

    return UNKNOWN;
}

/** True when the fix is to sign in again. */
export function isSessionExpired(error) {
    const code = error?.code || error?.error?.code;
    return code === 'unauthorised' || code === 'not_signed_in';
}

/** Turn an HTTP response body into an Error that describeError understands. */
export async function errorFromResponse(response, fallbackCode = 'server_error') {
    const body = await response.json().catch(() => null);
    const error = new Error(body?.error?.message || `Request failed (${response.status})`);
    error.code = body?.error?.code || fallbackCode;
    error.status = response.status;
    return error;
}

export const KNOWN_CODES = Object.keys(MESSAGES);

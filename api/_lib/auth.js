// Authenticate a caller from their Supabase access token.
//
// The client never sends an email or a user id of its own: the JWT is the only thing
// we trust, and the email in the returned object comes from that token.

import { HttpError } from './http.js';
import { supabaseAdmin } from './supabaseAdmin.js';

const SIGN_IN_AGAIN = {
    code: 'unauthorised',
    message: 'Your session has expired. Please sign in again.',
};

/**
 * Resolve the signed-in user, or throw a 401 (HttpError) that handleError turns into
 * a friendly response.
 */
export async function requireUser(req) {
    const header = req.headers?.authorization || req.headers?.Authorization || '';
    const match = /^Bearer\s+(\S+)$/i.exec(String(header));
    if (!match) {
        throw new HttpError(401, SIGN_IN_AGAIN.code, SIGN_IN_AGAIN.message);
    }

    const token = match[1];
    const { data, error } = await supabaseAdmin().auth.getUser(token);
    const user = data?.user;

    if (error || !user || !user.email) {
        throw new HttpError(401, SIGN_IN_AGAIN.code, SIGN_IN_AGAIN.message, {
            detail: error?.message || 'token rejected',
        });
    }

    return {
        id: user.id,
        email: String(user.email).trim().toLowerCase(),
        token,
    };
}

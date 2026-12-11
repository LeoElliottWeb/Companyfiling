import { describe, expect, it } from 'vitest';
import { describeError, errorFromResponse, isSessionExpired, KNOWN_CODES } from './errors.js';

describe('describeError', () => {
    it('maps a known API code to friendly wording', () => {
        const result = describeError({ code: 'company_not_found' });

        expect(result.code).toBe('company_not_found');
        expect(result.message).toMatch(/couldn't find that company/i);
    });

    it('reads a nested API body', () => {
        const result = describeError({ error: { code: 'not_paid', message: 'raw text' } });

        expect(result.message).toMatch(/have not received your payment/i);
    });

    it('recognises a failed fetch', () => {
        const failure = new TypeError('Failed to fetch');

        expect(describeError(failure).code).toBe('network');
        expect(describeError(failure).message).toMatch(/check your connection/i);
    });

    it('never echoes a raw server message for an unknown code', () => {
        const result = describeError({
            code: '23505',
            error: { message: 'duplicate key value violates unique constraint "users_pkey"' },
        });

        expect(result.message).not.toMatch(/duplicate key|constraint/);
        expect(result.message).toMatch(/something went wrong/i);
    });

    it('falls back for null and undefined', () => {
        expect(describeError(null).code).toBe('unknown');
        expect(describeError(undefined).message).toMatch(/something went wrong/i);
    });

    it('gives every known code a sentence that ends in a full stop', () => {
        for (const code of KNOWN_CODES) {
            const { message } = describeError({ code });
            expect(message, code).toMatch(/[.!]$/);
            expect(message.length, code).toBeGreaterThan(20);
        }
    });

    it('does not promise anything the service cannot do', () => {
        for (const code of KNOWN_CODES) {
            expect(describeError({ code }).message, code).not.toMatch(/guarantee|instant|100%/i);
        }
    });
});

describe('isSessionExpired', () => {
    it('is true for the two sign-in codes', () => {
        expect(isSessionExpired({ code: 'unauthorised' })).toBe(true);
        expect(isSessionExpired({ error: { code: 'not_signed_in' } })).toBe(true);
    });

    it('is false for everything else', () => {
        expect(isSessionExpired({ code: 'server_error' })).toBe(false);
        expect(isSessionExpired(null)).toBe(false);
    });
});

describe('errorFromResponse', () => {
    function response(body, status = 400) {
        return { ok: false, status, json: async () => body };
    }

    it('keeps the API code', async () => {
        const error = await errorFromResponse(response({ ok: false, error: { code: 'not_linked', message: 'x' } }));

        expect(error.code).toBe('not_linked');
        expect(error.status).toBe(400);
    });

    it('uses a fallback when the body is not JSON', async () => {
        const error = await errorFromResponse({ status: 502, json: async () => { throw new Error('no body'); } });

        expect(error.code).toBe('server_error');
        expect(error.status).toBe(502);
    });
});

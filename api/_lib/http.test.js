import { afterEach, describe, expect, it, vi } from 'vitest';
import { allowMethods, fail, handleError, HttpError, readJson, sendJson } from './http.js';
import { createMockRequest, createMockResponse } from './testUtils.js';

afterEach(() => {
    vi.restoreAllMocks();
});

describe('readJson', () => {
    it('parses a JSON body', async () => {
        const req = createMockRequest({ method: 'POST', body: JSON.stringify({ a: 1 }) });
        await expect(readJson(req)).resolves.toEqual({ a: 1 });
    });

    it('treats an empty body as an empty object', async () => {
        const req = createMockRequest({ method: 'POST' });
        await expect(readJson(req)).resolves.toEqual({});
    });

    it('rejects a body above the limit without buffering all of it', async () => {
        const body = JSON.stringify({ pad: 'x'.repeat(200) });
        const req = createMockRequest({ method: 'POST', body });
        await expect(readJson(req, { limit: 32 })).rejects.toMatchObject({
            status: 413,
            code: 'payload_too_large',
        });
    });

    it('rejects invalid JSON with a 400', async () => {
        const req = createMockRequest({ method: 'POST', body: '{not json' });
        await expect(readJson(req)).rejects.toMatchObject({ status: 400, code: 'invalid_json' });
    });

    it('uses a body that the platform already parsed', async () => {
        const req = createMockRequest({ method: 'POST' });
        req.body = { company_number: '12345678' };
        await expect(readJson(req)).resolves.toEqual({ company_number: '12345678' });
    });
});

describe('allowMethods', () => {
    it('answers 405 with an Allow header for a wrong method', () => {
        const res = createMockResponse();
        const method = allowMethods(createMockRequest({ method: 'POST' }), res, ['GET']);

        expect(method).toBeNull();
        expect(res.statusCode).toBe(405);
        expect(res.getHeader('allow')).toBe('GET');
        expect(res.body.error.code).toBe('method_not_allowed');
    });

    it('returns the uppercased method when it matches', () => {
        const res = createMockResponse();
        expect(allowMethods(createMockRequest({ method: 'get' }), res, ['GET'])).toBe('GET');
        expect(res.finished).toBe(false);
    });
});

describe('sendJson', () => {
    it('is not cached by default', () => {
        const res = createMockResponse();
        sendJson(res, 200, { ok: true });

        expect(res.statusCode).toBe(200);
        expect(res.getHeader('cache-control')).toBe('no-store');
        expect(res.getHeader('content-type')).toContain('application/json');
        expect(res.body).toEqual({ ok: true });
    });

    it('lets a caller opt into a public cache', () => {
        const res = createMockResponse();
        sendJson(res, 200, { ok: true }, { 'Cache-Control': 'public, s-maxage=300' });

        expect(res.getHeader('cache-control')).toBe('public, s-maxage=300');
    });
});

describe('fail and handleError', () => {
    it('keeps the technical detail out of the response', () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        const res = createMockResponse();

        fail(res, 500, 'server_error', 'Something went wrong.', { detail: 'relation "users" does not exist' });

        expect(res.statusCode).toBe(500);
        expect(res.body).toEqual({
            ok: false,
            error: { code: 'server_error', message: 'Something went wrong.' },
        });
        expect(JSON.stringify(res.body)).not.toContain('relation');
        expect(logged).toHaveBeenCalled();
    });

    it('maps an HttpError to its status and message', () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const res = createMockResponse();

        handleError(res, new HttpError(401, 'unauthorised', 'Please sign in again.'));

        expect(res.statusCode).toBe(401);
        expect(res.body.error).toEqual({ code: 'unauthorised', message: 'Please sign in again.' });
    });

    it('hides an unexpected error behind a generic message', () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const res = createMockResponse();

        handleError(res, new Error('connect ECONNREFUSED 10.0.0.1:5432'));

        expect(res.statusCode).toBe(500);
        expect(res.body.error.message).toBe(
            'Something went wrong on our side. Please try again in a moment.'
        );
        expect(JSON.stringify(res.body)).not.toContain('ECONNREFUSED');
    });
});

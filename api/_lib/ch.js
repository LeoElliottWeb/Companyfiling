// Read-only access to the Companies House public API.
//
// The API key is a server secret and is rate limited by Companies House (600 requests
// per 5 minutes per key), so every call from here is cached upstream by the proxy and
// given an 8 second budget with a single retry on a server error.

import { requireEnv } from './env.js';

const BASE_URL = 'https://api.company-information.service.gov.uk';
const TIMEOUT_MS = 8000;

export class CompaniesHouseError extends Error {
    constructor(status, message) {
        super(message);
        this.name = 'CompaniesHouseError';
        this.status = status;
    }
}

/** True when Companies House says the company does not exist. */
export function isNotFound(error) {
    return error instanceof CompaniesHouseError && error.status === 404;
}

/**
 * GET a Companies House resource and return parsed JSON.
 * `path` is relative to the API root, e.g. `company/12345678/officers`.
 */
export async function chGet(path, query = {}) {
    const url = new URL(`${BASE_URL}/${String(path).replace(/^\/+/, '')}`);
    for (const [name, value] of Object.entries(query)) {
        if (value === undefined || value === null || value === '') continue;
        url.searchParams.set(name, String(value));
    }

    const key = requireEnv('COMPANIES_HOUSE_API_KEY');
    const authorization = `Basic ${Buffer.from(`${key}:`).toString('base64')}`;

    let lastError = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
        try {
            const response = await fetch(url, {
                headers: { Authorization: authorization, Accept: 'application/json' },
                signal: controller.signal,
            });

            if (response.ok) return await response.json();
            if (response.status === 404) {
                throw new CompaniesHouseError(404, 'Company not found');
            }
            if (response.status >= 500) {
                lastError = new CompaniesHouseError(response.status, `Companies House ${response.status}`);
                continue;
            }
            throw new CompaniesHouseError(response.status, `Companies House ${response.status}`);
        } catch (error) {
            if (error instanceof CompaniesHouseError && error.status < 500) throw error;
            lastError = lastError || new CompaniesHouseError(0, 'Companies House did not respond');
        } finally {
            clearTimeout(timer);
        }
    }

    throw lastError || new CompaniesHouseError(0, 'Companies House did not respond');
}

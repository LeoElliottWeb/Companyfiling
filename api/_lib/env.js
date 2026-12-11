// Environment access for the serverless functions.
//
// Every secret is read here and nowhere else. A missing variable throws with the name
// in the message, so a mis-configured deployment fails loudly at the first request
// instead of silently falling back to something weaker.

export function requireEnv(name) {
    const value = process.env[name];
    if (typeof value !== 'string' || value.trim() === '') {
        throw new Error(`Missing required environment variable: ${name}`);
    }
    return value.trim();
}

/** Read a variable that may legitimately be absent (e.g. an optional feature flag). */
export function optionalEnv(name, fallback = null) {
    const value = process.env[name];
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback;
}

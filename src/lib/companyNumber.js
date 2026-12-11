// Companies House company numbers are 8 characters: either 8 digits, or a two-letter
// prefix (SC, NI, OC, SO, NC, FC, ...) followed by 6 digits. People type them with
// stray spaces or with the leading zero dropped, so normalise before comparing.

export const COMPANY_NUMBER_PATTERN = /^[A-Z0-9]{8}$/;

/**
 * Normalise user or URL input into the canonical form:
 * trim, strip internal whitespace, uppercase, and zero-pad short all-digit numbers.
 * Anything else is returned uppercased but otherwise untouched (it is not a valid
 * number, and validation will say so).
 */
export function normaliseCompanyNumber(input) {
    const raw = String(input ?? '')
        .replace(/\s+/g, '')
        .toUpperCase();

    if (!raw) return '';
    if (/^\d{1,7}$/.test(raw)) return raw.padStart(8, '0');
    return raw;
}

/** True when the input normalises to a well-formed 8-character company number. */
export function isValidCompanyNumber(input) {
    return COMPANY_NUMBER_PATTERN.test(normaliseCompanyNumber(input));
}

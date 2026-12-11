// Input checks shared by the API functions.

// `isEmail` has exactly one implementation, shared with the browser, so the two can
// never disagree about what a valid address is.
export { isEmail } from '../../src/lib/email.js';

/** Trim a value and cut it to `maxLength` characters. Non-strings become ''. */
export function clampString(value, maxLength) {
    if (typeof value !== 'string') return '';
    return value.trim().slice(0, maxLength);
}

/** Trim a value, or return null when it is missing or blank. */
export function optionalString(value, maxLength) {
    const text = clampString(value, maxLength);
    return text === '' ? null : text;
}

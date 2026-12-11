// Input checks shared by the API functions.
//
// These are deliberately pragmatic: they stop obvious rubbish and oversized values,
// and the real proof that an address exists is the one-time code we send to it.

// One @, at least one dot in the domain, no spaces. Not RFC 5322-complete on purpose.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const MAX_EMAIL_LENGTH = 254; // the practical SMTP limit

export function isEmail(value) {
    const email = String(value ?? '').trim();
    return email.length > 0 && email.length <= MAX_EMAIL_LENGTH && EMAIL_PATTERN.test(email);
}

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

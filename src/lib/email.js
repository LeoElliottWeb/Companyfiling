// One email check, used by the API and by the browser, so the two can never disagree.
//
// Pragmatic on purpose: it stops obvious rubbish and oversized values. The real proof
// that an address exists is the one-time code we send to it.

const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
const MAX_EMAIL_LENGTH = 254; // the practical SMTP limit

export function isEmail(value) {
    const email = String(value ?? '').trim();
    return email.length > 0 && email.length <= MAX_EMAIL_LENGTH && EMAIL_PATTERN.test(email);
}

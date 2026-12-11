// Customer-facing wording that must be used verbatim. Placeholders in {braces} are
// filled by fmt(). Keep the numbers here in step with src/lib/pricing.js:
// £75 total = £50 Companies House fee + £25 service fee.
export const COPY = {
    notGov: 'companyfiling.online is a private filing service run by {legalName}. We are not Companies House and we are not part of the UK government. You can file your confirmation statement yourself, directly with Companies House, for £50.',

    priceLine: '£75 in total: the £50 Companies House filing fee plus our £25 service fee. You pay once, when you file. No subscription.',

    vatRegistered: 'Our service fee includes VAT. The Companies House fee is not subject to VAT.',

    vatNotRegistered: 'No VAT is charged.',

    authCodeWhat: "Your company authentication code is a 6-character code from Companies House. It authorises online filings for your company, like a director's signature. Companies House posts it to your registered office after the company is set up. If you've lost it, you can ask Companies House for a reminder; it comes by post and can take up to 10 working days.",

    authCodeUse: 'We use your authentication code once, to submit this statement. We do not store it.',

    personalCodeWhat: 'Every director must verify their identity with Companies House and give their personal code in the confirmation statement. A personal code has 11 characters. Directors can verify directly with Companies House using GOV.UK One Login (free), or through an Authorised Corporate Service Provider. If a code is missing or wrong, Companies House rejects the statement.',

    personalCodeAlready: "This director's personal code has already been given to Companies House for this company.",

    reaWhat: 'Companies House needs an email address it can use to contact your company. It is not shown on the public register.',

    lawfulPurpose: 'I confirm that the intended future activities of the company are lawful.',

    s853a: 'I confirm that all information required to be delivered by the company to the registrar in relation to the confirmation period ending {date} under section 853A of the Companies Act 2006 either has been delivered or is being delivered at the same time as this confirmation statement.',

    authority: 'I am a director of {companyName}, or I am authorised by the company to file this statement and to use its authentication code.',

    noChangesOnly: 'This online service files confirmation statements where nothing has changed. If your SIC codes, share capital, shareholders or people with significant control have changed, contact us before you pay, or file directly with Companies House.',

    pscFollowUp: '{name} is also listed as a person with significant control (PSC). As a PSC, they must give their personal code to Companies House separately, within 14 days of the confirmation date ({date}), using Companies House\'s "Provide identity verification details for a PSC" service.',

    rejectedFree: 'Companies House did not accept the statement. You can correct the details and submit again; there is no extra charge from us.',

    testMode: 'Test mode: nothing was sent to Companies House.',

    deadlineFact: 'Your confirmation date is {madeUpTo}. Companies House must receive the statement by {due}.',

    consequences: 'If a confirmation statement is not filed, Companies House can take enforcement action. This can include financial penalties and striking the company off the register.',
};

const PLACEHOLDER = /\{([a-zA-Z0-9_]+)\}/g;

/**
 * Render a copy string with its placeholders filled.
 *
 * Throws on an unknown key, or on a placeholder that was not supplied, so a missing
 * fact surfaces in development instead of shipping as "{legalName}" on a live page.
 */
export function fmt(key, vars = {}) {
    const template = COPY[key];
    if (typeof template !== 'string') {
        throw new Error(`Unknown copy key: ${key}`);
    }
    return template.replace(PLACEHOLDER, (_match, name) => {
        const value = vars[name];
        if (value === undefined || value === null || value === '') {
            throw new Error(`Missing value for "${name}" in copy key "${key}"`);
        }
        return String(value);
    });
}

/** True when a copy key exists. Lets UI fall back without throwing. */
export function hasCopy(key) {
    return typeof COPY[key] === 'string';
}

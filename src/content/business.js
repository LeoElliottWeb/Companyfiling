// Facts shown to customers. A value of null means UNKNOWN, so any UI that needs
// it must stay hidden. Never guess a value here: a wrong legal fact is worse than
// a missing one. Owner-supplied values are marked OWNER.
export const BUSINESS = {
    tradingName: 'companyfiling.online',
    legalName: 'NoirSoft Ltd', // from the current footer
    companyNumber: null, // OWNER
    placeOfRegistration: null, // e.g. 'England and Wales'. OWNER
    registeredOffice: null, // single line. OWNER
    supportEmail: null, // OWNER (code currently uses sales@noirsoft.net)
    supportPhone: null,
    supportHours: null, // e.g. 'Mon-Fri 9:00-17:00 UK time'
    responseTime: null, // e.g. 'within 1 working day'
    icoRegistrationNumber: null,
    vat: { registered: null, number: null },
    acsp: { registered: false, name: null },
    dataLocation: null, // Supabase region, e.g. 'EU (Frankfurt)'
    refundPolicy: null, // one or two sentences. OWNER
    reviewSource: null, // { provider: 'trustpilot', url, businessUnitId } once real
    eligibleCompanyTypes: ['ltd'], // Companies House company "type" values we accept
    capabilities: {
        changesSupported: false, // SIC/shareholder/capital/PSC updates in the same filing
        reminders: false, // set true only after Phase 6 is deployed
        multiCompanyDashboard: false,
        veriffIdv: false, // Veriff UI stays hidden unless true AND acsp.registered
        showCorpTaxEstimate: false,
        requiresDirectorDob: false, // set by owner only if the filing backend needs it
        // Set true only when a statement can actually reach Companies House. The
        // deployed filing function still runs in gateway test mode and its credentials
        // are rejected (docs/PHASE2_ANSWERS.md), so we do not take payment yet.
        filingEnabled: false,
    },
    factsLastReviewed: '2026-12-11',
};

/**
 * Read a fact by dotted path, e.g. `fact('vat.registered')`.
 * Returns undefined when the path does not exist, so callers can treat a missing
 * fact the same way as a null one.
 */
export function fact(path) {
    return String(path)
        .split('.')
        .reduce((value, key) => (value == null ? undefined : value[key]), BUSINESS);
}

/**
 * True when a fact is present and usable in customer-facing text. `false` counts as
 * present (it is a real answer), `null`/`undefined`/'' do not.
 */
export function isKnown(path) {
    const value = fact(path);
    return value !== null && value !== undefined && value !== '';
}

import { describe, expect, it } from 'vitest';
import { BUSINESS, fact, isKnown } from './business.js';

describe('business facts', () => {
    it('knows the two facts that are already public', () => {
        expect(BUSINESS.tradingName).toBe('companyfiling.online');
        expect(BUSINESS.legalName).toBe('NoirSoft Ltd');
        expect(isKnown('legalName')).toBe(true);
    });

    it('leaves owner-supplied facts unknown until they are filled in', () => {
        // These are the trust disclosures; they must be supplied by the owner, never invented.
        for (const path of [
            'companyNumber',
            'placeOfRegistration',
            'registeredOffice',
            'supportEmail',
            'icoRegistrationNumber',
            'refundPolicy',
            'reviewSource',
            'dataLocation',
            'vat.registered',
            'vat.number',
        ]) {
            expect(fact(path), `${path} must stay null until the owner supplies it`).toBeNull();
        }
    });

    it('does not pretend to be an ACSP or to offer Veriff identity checks', () => {
        expect(BUSINESS.acsp.registered).toBe(false);
        expect(BUSINESS.capabilities.veriffIdv).toBe(false);
    });

    it('keeps capability flags boolean so UI can trust them', () => {
        for (const [name, value] of Object.entries(BUSINESS.capabilities)) {
            expect(typeof value, `capabilities.${name}`).toBe('boolean');
        }
    });

    it('only claims the company types the filing path supports', () => {
        expect(BUSINESS.eligibleCompanyTypes).toEqual(['ltd']);
    });

    it('records when the facts were last reviewed', () => {
        expect(BUSINESS.factsLastReviewed).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
});

describe('fact()', () => {
    it('reads nested values by dotted path', () => {
        expect(fact('vat.registered')).toBeNull();
        expect(fact('acsp.registered')).toBe(false);
        expect(fact('capabilities.changesSupported')).toBe(false);
    });

    it('returns undefined for a path that does not exist', () => {
        expect(fact('nope')).toBeUndefined();
        expect(fact('vat.nope.deeper')).toBeUndefined();
    });

    it('treats false as a known answer and null/empty as unknown', () => {
        expect(isKnown('acsp.registered')).toBe(true);
        expect(isKnown('capabilities.changesSupported')).toBe(true);
        expect(isKnown('companyNumber')).toBe(false);
        expect(isKnown('nope')).toBe(false);
    });
});

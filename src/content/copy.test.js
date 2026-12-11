import { describe, expect, it } from 'vitest';
import { COPY, fmt, hasCopy } from './copy.js';
import { SERVICE_TOTAL_GBP, STATUTORY_CS01_FEE_GBP } from '../lib/pricing.js';

const EVERY_PLACEHOLDER = {
    legalName: 'NoirSoft Ltd',
    date: '11 December 2026',
    companyName: 'Example Trading Ltd',
    name: 'Jane Doe',
    madeUpTo: '11 December 2026',
    due: '25 December 2026',
};

describe('fmt', () => {
    it('fills a single placeholder', () => {
        expect(fmt('notGov', { legalName: 'NoirSoft Ltd' })).toBe(
            COPY.notGov.replace('{legalName}', 'NoirSoft Ltd')
        );
        expect(fmt('notGov', { legalName: 'NoirSoft Ltd' })).toContain('We are not Companies House');
    });

    it('fills repeated and multiple placeholders', () => {
        expect(fmt('deadlineFact', { madeUpTo: '1 May 2027', due: '15 May 2027' })).toBe(
            'Your confirmation date is 1 May 2027. Companies House must receive the statement by 15 May 2027.'
        );
    });

    it('leaves text without placeholders untouched', () => {
        expect(fmt('authCodeUse')).toBe(COPY.authCodeUse);
        expect(fmt('testMode')).toBe('Test mode: nothing was sent to Companies House.');
    });

    it('accepts numbers as values', () => {
        expect(fmt('authority', { companyName: 12345 })).toContain('director of 12345');
    });

    it('throws on an unknown key instead of rendering a blank label', () => {
        expect(() => fmt('nope')).toThrow(/Unknown copy key: nope/);
        expect(hasCopy('nope')).toBe(false);
        expect(hasCopy('notGov')).toBe(true);
    });

    it('throws when a placeholder has no value', () => {
        expect(() => fmt('notGov')).toThrow(/Missing value for "legalName"/);
        expect(() => fmt('notGov', { legalName: '' })).toThrow(/Missing value for "legalName"/);
        expect(() => fmt('notGov', { legalName: null })).toThrow(/Missing value for "legalName"/);
    });
});

describe('copy deck', () => {
    it('can render every entry with a full set of values', () => {
        for (const key of Object.keys(COPY)) {
            expect(fmt(key, EVERY_PLACEHOLDER)).not.toMatch(/\{[a-zA-Z0-9_]+\}/);
        }
    });

    it('quotes the same fees as pricing.js', () => {
        expect(COPY.priceLine).toContain(`£${SERVICE_TOTAL_GBP}`);
        expect(COPY.priceLine).toContain(`£${STATUTORY_CS01_FEE_GBP}`);
        expect(COPY.priceLine).toContain(`£${SERVICE_TOTAL_GBP - STATUTORY_CS01_FEE_GBP}`);
        expect(COPY.notGov).toContain(`£${STATUTORY_CS01_FEE_GBP}`);
    });

    it('never claims to be Companies House', () => {
        // The ban is on claiming to BE the registrar, which the notGov line must rule out.
        expect(COPY.notGov).toContain('We are not Companies House');
        expect(COPY.notGov).toContain('not part of the UK government');
    });
});

import { describe, expect, it } from 'vitest';
import {
    COMPANY_NUMBER_PATTERN,
    isValidCompanyNumber,
    normaliseCompanyNumber,
} from './companyNumber.js';

describe('normaliseCompanyNumber', () => {
    it('trims, strips inner whitespace and uppercases', () => {
        expect(normaliseCompanyNumber('  sc123456 ')).toBe('SC123456');
        expect(normaliseCompanyNumber('sc 123 456')).toBe('SC123456');
    });

    it('zero-pads short all-digit numbers to eight characters', () => {
        expect(normaliseCompanyNumber('1234567')).toBe('01234567');
        expect(normaliseCompanyNumber('123456')).toBe('00123456');
        expect(normaliseCompanyNumber('1')).toBe('00000001');
    });

    it('leaves eight-character and prefixed numbers alone', () => {
        expect(normaliseCompanyNumber('12345678')).toBe('12345678');
        expect(normaliseCompanyNumber('SC123456')).toBe('SC123456');
        expect(normaliseCompanyNumber('NI012345')).toBe('NI012345');
    });

    it('returns an empty string for empty or missing input', () => {
        expect(normaliseCompanyNumber('')).toBe('');
        expect(normaliseCompanyNumber('   ')).toBe('');
        expect(normaliseCompanyNumber(null)).toBe('');
        expect(normaliseCompanyNumber(undefined)).toBe('');
    });

    it('judges validity after normalising, not before', () => {
        expect(isValidCompanyNumber('1234567')).toBe(true);
        expect(isValidCompanyNumber(' sc123456 ')).toBe(true);
        expect(isValidCompanyNumber('123456789')).toBe(false);
        expect(isValidCompanyNumber('SC12345')).toBe(false);
        expect(isValidCompanyNumber('')).toBe(false);
        expect(isValidCompanyNumber('AB-12345')).toBe(false);
        expect(isValidCompanyNumber(undefined)).toBe(false);
    });

    it('exposes the pattern it validates against', () => {
        expect(COMPANY_NUMBER_PATTERN.test('SC123456')).toBe(true);
        expect(COMPANY_NUMBER_PATTERN.test('sc123456')).toBe(false);
    });
});

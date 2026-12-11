import { describe, expect, it } from 'vitest';
import {
    SERVICE_TOTAL_GBP,
    STATUTORY_CS01_FEE_GBP,
    formatGBP,
    splitTotal,
} from './pricing.js';

describe('pricing constants', () => {
    it('are the fees in force since 1 February 2026', () => {
        expect(STATUTORY_CS01_FEE_GBP).toBe(50);
        expect(SERVICE_TOTAL_GBP).toBe(75);
    });
});

describe('splitTotal', () => {
    it('splits the shelf price into £50 statutory and £25 service', () => {
        expect(splitTotal(75)).toEqual({ statutory: 50, service: 25, total: 75 });
    });

    it('allows a total equal to the statutory fee, with no service fee', () => {
        expect(splitTotal(50)).toEqual({ statutory: 50, service: 0, total: 50 });
    });

    it('works in pence, so no floating point noise appears', () => {
        expect(splitTotal(75.1)).toEqual({ statutory: 50, service: 25.1, total: 75.1 });
        expect(splitTotal(75.35)).toEqual({ statutory: 50, service: 25.35, total: 75.35 });
    });

    it('rejects a total that does not cover the Companies House fee', () => {
        expect(() => splitTotal(49.99)).toThrow(/below the Companies House fee/);
    });

    it('rejects nonsense input', () => {
        expect(() => splitTotal(Number.NaN)).toThrow();
        expect(() => splitTotal(-75)).toThrow();
        expect(() => splitTotal('75')).toThrow();
        expect(() => splitTotal(undefined)).toThrow();
    });
});

describe('formatGBP', () => {
    it('writes whole pounds without decimals', () => {
        expect(formatGBP(75)).toBe('£75');
        expect(formatGBP(50)).toBe('£50');
        expect(formatGBP(0)).toBe('£0');
    });

    it('writes part pounds with two decimals', () => {
        expect(formatGBP(75.5)).toBe('£75.50');
        expect(formatGBP(25.05)).toBe('£25.05');
    });

    it('rejects values with more precision than a penny', () => {
        expect(() => formatGBP(75.005)).toThrow(/at most two decimals/);
        expect(() => formatGBP(Number.NaN)).toThrow();
    });
});

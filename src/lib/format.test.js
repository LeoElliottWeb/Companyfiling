import { describe, expect, it } from 'vitest';
import {
    estimatedCorpTaxDates,
    formatAddress,
    formatCurrency,
    formatDate,
    formatOfficerName,
    formatStatus,
    isDueWithinThreeMonths,
    isOverdue,
} from './format.js';

describe('formatDate', () => {
    it('writes dates the way the site does', () => {
        expect(formatDate('2027-01-01')).toBe('1 January 2027');
        expect(formatDate('2026-12-11')).toBe('11 December 2026');
    });

    it('says so when there is no date', () => {
        expect(formatDate(null)).toBe('Not available');
        expect(formatDate('')).toBe('Not available');
    });

    it('passes through something it cannot parse', () => {
        expect(formatDate('not a date')).toBe('not a date');
    });
});

describe('formatAddress', () => {
    it('joins the parts that exist', () => {
        expect(
            formatAddress({ premises: '1', address_line_1: 'Example Street', locality: 'London', postal_code: 'N1 1AA' })
        ).toBe('1, Example Street, London, N1 1AA');
    });

    it('handles a missing address', () => {
        expect(formatAddress(null)).toBe('Not available');
    });
});

describe('formatStatus', () => {
    it('turns register values into words', () => {
        expect(formatStatus('corporate-director')).toBe('Corporate Director');
        expect(formatStatus('ltd')).toBe('Ltd');
        expect(formatStatus('')).toBe('Unknown');
    });
});

describe('formatOfficerName', () => {
    it('swaps the register order round', () => {
        expect(formatOfficerName('SMITH, Jane')).toBe('Jane Smith');
        expect(formatOfficerName('O`BRIEN, Sean')).toBe('Sean O`Brien');
    });

    it('leaves a plain name alone', () => {
        expect(formatOfficerName('Jane Smith')).toBe('Jane Smith');
        expect(formatOfficerName(null)).toBe('');
    });
});

describe('formatCurrency', () => {
    it('writes pounds', () => {
        expect(formatCurrency(75)).toBe('£75.00');
        expect(formatCurrency(0)).toBe('£0.00');
    });

    it('uses a dash for nothing', () => {
        expect(formatCurrency(null)).toBe('—');
        expect(formatCurrency(undefined)).toBe('—');
        expect(formatCurrency('abc')).toBe('—');
    });
});

describe('isOverdue / isDueWithinThreeMonths', () => {
    const today = new Date('2026-12-11T12:00:00Z');

    it('never calls today overdue', () => {
        expect(isOverdue('2026-12-11', today)).toBe(false);
        expect(isOverdue('2026-12-10', today)).toBe(true);
    });

    it('counts the next three months as due soon', () => {
        expect(isDueWithinThreeMonths('2027-01-15', today)).toBe(true);
        expect(isDueWithinThreeMonths('2027-03-11', today)).toBe(true);
        expect(isDueWithinThreeMonths('2027-04-11', today)).toBe(false);
    });

    it('does not call a past date due soon', () => {
        expect(isDueWithinThreeMonths('2026-01-01', today)).toBe(false);
    });

    it('copes with rubbish', () => {
        expect(isOverdue(null, today)).toBe(false);
        expect(isDueWithinThreeMonths('nope', today)).toBe(false);
    });
});

describe('estimatedCorpTaxDates', () => {
    it('puts payment 9 months and 1 day after a month-end period', () => {
        expect(estimatedCorpTaxDates('2026-12-31')).toEqual({
            paymentDue: '2027-10-01',
            returnDue: '2027-12-31',
        });
    });

    it('handles a mid-month period', () => {
        expect(estimatedCorpTaxDates('2026-06-15')).toEqual({
            paymentDue: '2027-03-16',
            returnDue: '2027-06-15',
        });
    });

    it('returns nothing when it cannot compute', () => {
        expect(estimatedCorpTaxDates(null)).toEqual({ paymentDue: null, returnDue: null });
        expect(estimatedCorpTaxDates('nope')).toEqual({ paymentDue: null, returnDue: null });
    });
});

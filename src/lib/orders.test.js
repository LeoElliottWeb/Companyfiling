import { describe, expect, it } from 'vitest';
import { hasPaidOrder, pickCurrentOrder } from './orders.js';

const profile = (madeUpTo) => ({ confirmation_statement: { next_made_up_to: madeUpTo } });

describe('pickCurrentOrder', () => {
    it('returns null when there are no orders', () => {
        expect(pickCurrentOrder([], profile('2027-01-01'))).toBeNull();
        expect(pickCurrentOrder(undefined, profile('2027-01-01'))).toBeNull();
    });

    it('picks the order for the statement currently due', () => {
        const orders = [
            { id: 'new', confirmation_date: '2028-01-01', payment_status: 'pending' },
            { id: 'current', confirmation_date: '2027-01-01', payment_status: 'paid' },
        ];

        expect(pickCurrentOrder(orders, profile('2027-01-01'))?.id).toBe('current');
    });

    it('falls back to the newest order when no date matches', () => {
        const orders = [{ id: 'newest', confirmation_date: '2028-01-01' }];

        expect(pickCurrentOrder(orders, profile('2027-01-01'))?.id).toBe('newest');
    });

    it('falls back to the newest order when the register has no date', () => {
        const orders = [{ id: 'a', confirmation_date: '2028-01-01' }];

        expect(pickCurrentOrder(orders, {})?.id).toBe('a');
        expect(pickCurrentOrder(orders, null)?.id).toBe('a');
    });
});

describe('hasPaidOrder', () => {
    it('is true only for a paid order on the current statement', () => {
        expect(
            hasPaidOrder({
                company: profile('2027-01-01'),
                orders: [{ id: 'o1', confirmation_date: '2027-01-01', payment_status: 'paid' }],
            })
        ).toBe(true);
    });

    it('is false for a pending, expired or refunded order', () => {
        for (const payment_status of ['pending', 'expired', 'refunded']) {
            expect(
                hasPaidOrder({
                    company: profile('2027-01-01'),
                    orders: [{ id: 'o1', confirmation_date: '2027-01-01', payment_status }],
                })
            ).toBe(false);
        }
    });

    it('is false when the profile has no orders at all', () => {
        expect(hasPaidOrder(null)).toBe(false);
        expect(hasPaidOrder({ company: profile('2027-01-01'), orders: [] })).toBe(false);
    });

    it('does not let last year’s paid order unlock this year’s statement', () => {
        // The statement due now has its own (unpaid) order, so the older paid one is
        // not treated as payment for it.
        const orders = [
            { id: 'new', confirmation_date: '2028-01-01', payment_status: 'pending' },
            { id: 'old', confirmation_date: '2027-01-01', payment_status: 'paid' },
        ];

        expect(pickCurrentOrder(orders, profile('2028-01-01'))?.id).toBe('new');
        expect(hasPaidOrder({ company: profile('2028-01-01'), orders })).toBe(false);
    });
});

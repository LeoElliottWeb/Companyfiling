// @vitest-environment jsdom
import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import * as axeModule from 'axe-core';
import Overview from './Overview.jsx';
import Account from './Account.jsx';
import PortalLayout from './PortalLayout.jsx';
import TaskList from './cs01/TaskList.jsx';
import CheckAnswersAndPay from './cs01/CheckAnswersAndPay.jsx';
import { emptyDraft, taskStates } from '../lib/cs01.js';

const axe = axeModule.default || axeModule;

const COMPANY = {
    company_name: 'FERNUNI JOB LTD',
    company_number: '00445790',
    type: 'ltd',
    company_status: 'active',
    date_of_creation: '2004-06-01',
    sic_codes: ['62020'],
    registered_office_address: {
        address_line_1: '1 Example Street',
        locality: 'London',
        postal_code: 'EC1A 1BB',
    },
    accounts: {
        next_due: '2026-09-30',
        next_made_up_to: '2025-12-31',
        last_accounts: { made_up_to: '2024-12-31' },
    },
    confirmation_statement: {
        next_due: '2027-01-14',
        next_made_up_to: '2026-12-31',
        overdue: false,
    },
};

const DIRECTORS = [
    { name: 'Jane Smith', role: 'Director' },
    { name: 'John Doe', role: 'Director' },
];

afterEach(cleanup);

/**
 * Colour contrast needs layout, which jsdom does not do, so axe reports it as
 * "incomplete" rather than a violation. Everything else is a real check.
 */
async function seriousViolations(container) {
    const results = await axe.run(container, {
        rules: { 'color-contrast': { enabled: false } },
    });
    return results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
}

function report(violations) {
    return violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.html).join(' | ')}`).join('\n');
}

describe('accessibility smoke test', () => {
    it('Overview with a company has no serious violations', async () => {
        const { container } = render(
            <PortalLayout view="company" onNavigate={() => {}} onSignOut={() => {}} isMobile={false}>
                <Overview
                    company={COMPANY}
                    companyNumber="00445790"
                    companyName="FERNUNI JOB LTD"
                    directors={DIRECTORS}
                    order={null}
                    isFiled={false}
                    loading={false}
                    userEmail="owner@example.co.uk"
                    showCorpTaxEstimate
                    onFile={() => {}}
                    onOpenAccount={() => {}}
                />
            </PortalLayout>
        );
        const violations = await seriousViolations(container);
        expect(report(violations)).toBe('');
    });

    it('Overview while loading has no serious violations', async () => {
        const { container } = render(
            <Overview
                company={null}
                companyNumber=""
                companyName=""
                loading
                onFile={() => {}}
                onOpenAccount={() => {}}
            />
        );
        const violations = await seriousViolations(container);
        expect(report(violations)).toBe('');
    });

    it('Account has no serious violations', async () => {
        const { container } = render(
            <Account
                email="owner@example.co.uk"
                companyName="FERNUNI JOB LTD"
                companyNumber="00445790"
                emailDraft=""
                onEmailDraftChange={() => {}}
                onEmailSubmit={() => {}}
                emailBusy={false}
                emailMessage={null}
                onSignOut={() => {}}
                onSignOutEverywhere={() => {}}
            />
        );
        const violations = await seriousViolations(container);
        expect(report(violations)).toBe('');
    });

    it('the task list has no serious violations', async () => {
        const draft = { ...emptyDraft(), changed: false };
        const states = taskStates({
            draft,
            directors: DIRECTORS,
            isPaid: true,
            changesSupported: true,
        });
        const { container } = render(<TaskList states={states} active="identity" onSelect={() => {}} />);
        const violations = await seriousViolations(container);
        expect(report(violations)).toBe('');
    });

    it('check your answers has no serious violations', async () => {
        const draft = {
            ...emptyDraft(),
            changed: false,
            registeredEmail: 'owner@example.co.uk',
            registeredEmailConfirmed: true,
            declarations: { lawful: true, s853a: true, authority: true },
            directors: { 'Jane Smith': { mode: 'already' } },
        };
        const { container } = render(
            <CheckAnswersAndPay
                company={COMPANY}
                directors={DIRECTORS}
                draft={draft}
                price={75}
                filingEnabled={false}
                paying={false}
                paymentError={null}
                onChange={() => {}}
                onPay={() => {}}
            />
        );
        const violations = await seriousViolations(container);
        expect(report(violations)).toBe('');
    });
});

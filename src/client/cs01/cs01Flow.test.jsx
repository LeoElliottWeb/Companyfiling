import { describe, expect, it } from 'vitest';
import Cs01Flow from './Cs01Flow.jsx';
import TaskList from './TaskList.jsx';
import CheckCompanyDetails from './CheckCompanyDetails.jsx';
import DirectorsIdentity from './DirectorsIdentity.jsx';
import RegisteredEmail from './RegisteredEmail.jsx';
import Declarations from './Declarations.jsx';
import CheckAnswersAndPay from './CheckAnswersAndPay.jsx';
import AuthCodeAndSubmit from './AuthCodeAndSubmit.jsx';
import FilingStatus from './FilingStatus.jsx';
import useCs01Draft from './useCs01Draft.js';
import { formatAddressOf, formatDateOf } from './format.js';

// The flow is a chain of imports; a typo in any of them breaks the whole portal. This
// test is cheap insurance that every module still resolves and exports what it claims.
describe('cs01 flow modules', () => {
    it('exports a component from every step', () => {
        for (const component of [
            Cs01Flow,
            TaskList,
            CheckCompanyDetails,
            DirectorsIdentity,
            RegisteredEmail,
            Declarations,
            CheckAnswersAndPay,
            AuthCodeAndSubmit,
            FilingStatus,
        ]) {
            expect(typeof component).toBe('function');
        }
        expect(typeof useCs01Draft).toBe('function');
    });

    it('formats dates and addresses the way the flow needs', () => {
        expect(formatDateOf('2027-01-01')).toBe('1 January 2027');
        expect(formatDateOf(null)).toBe('Not available');
        expect(formatAddressOf({ address_line_1: '1 Example Street', locality: 'London' })).toBe(
            '1 Example Street, London'
        );
        expect(formatAddressOf(null)).toBe('Not available');
    });
});

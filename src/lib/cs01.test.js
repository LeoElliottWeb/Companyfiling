import { describe, expect, it } from 'vitest';
import {
    TASK_STATUS,
    canStartPayment,
    describeRejection,
    emptyDraft,
    hasCorporateDirector,
    isAccepted,
    isValidAuthCode,
    isValidPersonalCode,
    matchPsc,
    nextTask,
    normaliseAuthCode,
    normalisePersonName,
    normalisePersonalCode,
    pscFollowUps,
    redactFilingPayload,
    taskStates,
    validateSubmission,
} from './cs01.js';

const director = (name, role = 'director') => ({ name, officer_role: role });

const completeDraft = () => ({
    ...emptyDraft(),
    changed: false,
    directors: {
        'SMITH, Jane': { mode: 'already' },
        'DOE, John': { mode: 'enter', code: 'ABC12345678' },
    },
    registeredEmail: 'filings@example.co.uk',
    registeredEmailConfirmed: true,
    declarations: { lawful: true, s853a: true, authority: true },
});

describe('codes', () => {
    it('normalises personal codes from real-world input', () => {
        expect(normalisePersonalCode(' abc-123 45678 ')).toBe('ABC12345678');
        expect(normalisePersonalCode(undefined)).toBe('');
    });

    it('accepts 11 alphanumeric characters only', () => {
        expect(isValidPersonalCode('ABC12345678')).toBe(true);
        expect(isValidPersonalCode('abc 1234 5678')).toBe(true);
        expect(isValidPersonalCode('ABC1234567')).toBe(false);
        expect(isValidPersonalCode('ABC123456789')).toBe(false);
        expect(isValidPersonalCode('ABC-234-5678')).toBe(false);
        expect(isValidPersonalCode('')).toBe(false);
    });

    it('accepts a 6-character authentication code', () => {
        expect(normaliseAuthCode(' ab12cd ')).toBe('AB12CD');
        expect(isValidAuthCode('AB12CD')).toBe(true);
        expect(isValidAuthCode('AB12C')).toBe(false);
        expect(isValidAuthCode('AB12CDE')).toBe(false);
    });
});

describe('taskStates', () => {
    const directors = [director('SMITH, Jane'), director('DOE, John')];

    it('starts with only the first task available', () => {
        const states = taskStates({ draft: emptyDraft(), directors });

        expect(states.details).toBe(TASK_STATUS.NOT_STARTED);
        expect(states.identity).toBe(TASK_STATUS.NOT_STARTED);
        expect(states.email).toBe(TASK_STATUS.NOT_STARTED);
        expect(states.declarations).toBe(TASK_STATUS.NOT_STARTED);
        expect(states.pay).toBe(TASK_STATUS.CANNOT_START);
        expect(states.submit).toBe(TASK_STATUS.CANNOT_START);
        expect(nextTask(states)).toBe('details');
    });

    it('completes everything once every answer is given', () => {
        const states = taskStates({ draft: completeDraft(), directors });

        expect(states).toEqual({
            details: TASK_STATUS.COMPLETED,
            identity: TASK_STATUS.COMPLETED,
            email: TASK_STATUS.COMPLETED,
            declarations: TASK_STATUS.COMPLETED,
            pay: TASK_STATUS.NOT_STARTED,
            submit: TASK_STATUS.CANNOT_START,
        });
        expect(canStartPayment(states)).toBe(true);
        expect(nextTask(states)).toBe('pay');
    });

    it('unlocks submit only after payment', () => {
        const states = taskStates({ draft: completeDraft(), directors, isPaid: true });

        expect(states.pay).toBe(TASK_STATUS.COMPLETED);
        expect(states.submit).toBe(TASK_STATUS.NOT_STARTED);
        expect(nextTask(states)).toBe('submit');
    });

    it('blocks everything when the customer says the details have changed', () => {
        const states = taskStates({
            draft: { ...completeDraft(), changed: true },
            directors,
            changesSupported: false,
        });

        expect(states.details).toBe(TASK_STATUS.CANNOT_START);
    });

    it('blocks identity verification for a corporate director', () => {
        const states = taskStates({
            draft: completeDraft(),
            directors: [...directors, director('EXAMPLE HOLDINGS LTD', 'corporate-director')],
        });

        expect(states.identity).toBe(TASK_STATUS.CANNOT_START);
    });

    it('marks partial answers as in progress', () => {
        const draft = { ...emptyDraft(), directors: { 'SMITH, Jane': { mode: 'already' } } };
        const states = taskStates({ draft, directors });

        expect(states.identity).toBe(TASK_STATUS.IN_PROGRESS);
    });

    it('does not accept a personal code of the wrong length', () => {
        const draft = {
            ...completeDraft(),
            directors: { 'SMITH, Jane': { mode: 'enter', code: 'SHORT' }, 'DOE, John': { mode: 'already' } },
        };

        expect(taskStates({ draft, directors }).identity).toBe(TASK_STATUS.IN_PROGRESS);
    });

    it('needs the email confirmation tick as well as the address', () => {
        const draft = { ...completeDraft(), registeredEmailConfirmed: false };

        expect(taskStates({ draft, directors }).email).toBe(TASK_STATUS.IN_PROGRESS);
    });

    it('rejects an address that is not an email', () => {
        const draft = { ...completeDraft(), registeredEmail: 'not-an-address' };

        expect(taskStates({ draft, directors }).email).toBe(TASK_STATUS.IN_PROGRESS);
    });

    it('requires all three declarations', () => {
        const draft = { ...completeDraft(), declarations: { lawful: true, s853a: true, authority: false } };

        expect(taskStates({ draft, directors }).declarations).toBe(TASK_STATUS.IN_PROGRESS);
    });

    it('treats a missing draft as empty', () => {
        const states = taskStates({ draft: null, directors });
        expect(states.details).toBe(TASK_STATUS.NOT_STARTED);
    });
});

describe('validateSubmission', () => {
    const directors = [director('SMITH, Jane')];

    it('accepts a complete draft', () => {
        const result = validateSubmission({ draft: completeDraft(), directors });

        expect(result.ok).toBe(true);
        expect(result.errors).toEqual({});
    });

    it('reports every missing task', () => {
        const result = validateSubmission({ draft: emptyDraft(), directors });

        expect(result.ok).toBe(false);
        expect(Object.keys(result.errors).sort()).toEqual([
            'declarations',
            'details',
            'email',
            'identity',
        ]);
    });

    it('explains the "something has changed" block separately', () => {
        const result = validateSubmission({
            draft: { ...completeDraft(), changed: true },
            directors,
            changesSupported: false,
        });

        expect(result.errors.details).toMatch(/only files statements where nothing has changed/);
    });
});

describe('hasCorporateDirector', () => {
    it('spots a corporate director', () => {
        expect(hasCorporateDirector([director('X LTD', 'corporate-director')])).toBe(true);
        expect(hasCorporateDirector([director('SMITH, Jane')])).toBe(false);
        expect(hasCorporateDirector()).toBe(false);
    });
});

describe('PSC matching', () => {
    const pscs = [
        { name: 'Jane Smith', kind: 'individual-person-with-significant-control' },
        { name: 'John Q Doe' },
    ];

    it('normalises names the way Companies House writes them', () => {
        expect(normalisePersonName('SMITH, Jane')).toBe('jane smith');
        expect(normalisePersonName('Dr Jane Smith')).toBe('jane smith');
        expect(normalisePersonName(undefined)).toBe('');
    });

    it('matches an exact name regardless of order and punctuation', () => {
        expect(matchPsc('SMITH, Jane', pscs)).toMatchObject({ certainty: 'certain' });
    });

    it('treats an initial-and-surname coincidence as merely possible', () => {
        expect(matchPsc('DOE, John', [{ name: 'J Doe' }])).toMatchObject({ certainty: 'possible' });
    });

    it('does not match on surname alone', () => {
        expect(matchPsc('DOE, Anne', [{ name: 'John Q Doe' }])).toEqual({
            certainty: null,
            psc: null,
        });
    });

    it('returns nothing when the names are unrelated', () => {
        expect(matchPsc('BROWN, Alice', pscs)).toEqual({ certainty: null, psc: null });
    });

    it('lists only directors that may also be PSCs', () => {
        const follow = pscFollowUps(
            [director('SMITH, Jane'), director('BROWN, Alice')],
            pscs
        );

        expect(follow).toHaveLength(1);
        expect(follow[0].certainty).toBe('certain');
        expect(follow[0].psc.name).toBe('Jane Smith');
    });
});

describe('describeRejection', () => {
    it('maps a personal-code rejection', () => {
        expect(describeRejection('Personal code not recognised')).toMatch(/personal code/);
    });

    it('maps an authentication failure', () => {
        expect(describeRejection('Authorisation Failure')).toMatch(/authentication code/);
    });

    it('maps a duplicate filing', () => {
        expect(describeRejection('Statement already filed')).toMatch(/already has a statement/);
    });

    it('falls back to a neutral message and never echoes the raw text', () => {
        const text = describeRejection('ORA-00001: unique constraint violated');

        expect(text).not.toContain('ORA');
        expect(text).toMatch(/did not accept the statement/);
    });

    it('copes with an empty reason', () => {
        expect(describeRejection(null)).toMatch(/did not accept the statement/);
    });
});

describe('isAccepted', () => {
    const company = { confirmation_statement: { last_made_up_to: '2027-01-01' } };

    it('is true when the order says accepted', () => {
        expect(isAccepted(company, { filing_status: 'accepted', confirmation_date: '2027-01-01' })).toBe(true);
    });

    it('is true when the register has caught up with a submitted order', () => {
        expect(isAccepted(company, { filing_status: 'submitted', confirmation_date: '2027-01-01' })).toBe(true);
    });

    it('is false while the register still shows an older statement', () => {
        const older = { confirmation_statement: { last_made_up_to: '2026-01-01' } };
        expect(isAccepted(older, { filing_status: 'submitted', confirmation_date: '2027-01-01' })).toBe(false);
    });

    it('is false for an unpaid order', () => {
        expect(isAccepted(company, { filing_status: 'not_submitted', confirmation_date: '2027-01-01' })).toBe(false);
        expect(isAccepted(company, null)).toBe(false);
    });
});

describe('redactFilingPayload', () => {
    it('removes both kinds of code and leaves the rest alone', () => {
        const redacted = redactFilingPayload({
            company_number: '12345678',
            authentication_code: 'AB12CD',
            registered_email_address: 'filings@example.co.uk',
            directors: [{ name: 'Jane Smith', personal_code: 'ABC12345678' }, { name: 'John Doe' }],
        });

        expect(redacted.authentication_code).toBe('[redacted]');
        expect(redacted.directors[0].personal_code).toBe('[redacted]');
        expect(redacted.directors[1]).toEqual({ name: 'John Doe' });
        expect(redacted.company_number).toBe('12345678');
        expect(JSON.stringify(redacted)).not.toContain('AB12CD');
        expect(JSON.stringify(redacted)).not.toContain('ABC12345678');
    });

    it('does not mutate the original', () => {
        const original = { authentication_code: 'AB12CD' };
        redactFilingPayload(original);
        expect(original.authentication_code).toBe('AB12CD');
    });

    it('copes with nothing at all', () => {
        expect(redactFilingPayload(null)).toEqual({});
    });
});

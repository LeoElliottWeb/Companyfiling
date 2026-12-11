// CS01 flow logic: the rules behind the task list, in one place and without React.
//
// The same functions run in the browser (to enable buttons) and on the server (to
// refuse a filing that was not actually completed), so a customer cannot skip a step
// by editing the page.

import { isEmail } from './email.js';

export const PERSONAL_CODE_LENGTH = 11;
export const AUTH_CODE_LENGTH = 6;

const PERSONAL_CODE_PATTERN = /^[A-Z0-9]{11}$/;
const AUTH_CODE_PATTERN = /^[A-Z0-9]{6}$/;

// ─────────────────────────── codes ───────────────────────────

/** Strip spaces and hyphens, uppercase. People copy these from letters and emails. */
export function normalisePersonalCode(value) {
    return String(value ?? '')
        .replace(/[\s-]/g, '')
        .toUpperCase();
}

export function isValidPersonalCode(value) {
    return PERSONAL_CODE_PATTERN.test(normalisePersonalCode(value));
}

export function normaliseAuthCode(value) {
    return String(value ?? '')
        .replace(/\s/g, '')
        .toUpperCase();
}

export function isValidAuthCode(value) {
    return AUTH_CODE_PATTERN.test(normaliseAuthCode(value));
}

// ─────────────────────────── tasks ───────────────────────────

export const TASK_STATUS = {
    NOT_STARTED: 'not_started',
    IN_PROGRESS: 'in_progress',
    COMPLETED: 'completed',
    CANNOT_START: 'cannot_start',
};

export const TASK_STATUS_LABEL = {
    not_started: 'Not started',
    in_progress: 'In progress',
    completed: 'Completed',
    cannot_start: 'Cannot start yet',
};

export const TASK_ORDER = ['details', 'identity', 'email', 'declarations', 'pay', 'submit'];

export const TASK_TITLES = {
    details: 'Check company details',
    identity: 'Directors’ identity verification',
    email: 'Registered email address',
    declarations: 'Declarations',
    pay: 'Check your answers and pay',
    submit: 'Authentication code and submit',
};

/** A draft with nothing answered. The authentication code is never part of it. */
export function emptyDraft() {
    return {
        changed: null,
        directors: {},
        registeredEmail: '',
        registeredEmailConfirmed: false,
        declarations: { lawful: false, s853a: false, authority: false },
    };
}

/** Directors the flow must ask about: current individuals. */
export function hasCorporateDirector(directors = []) {
    return directors.some((director) => /corporate/i.test(director?.officer_role || ''));
}

function directorAnswer(draft, director) {
    return draft?.directors?.[director.name] || {};
}

function identityComplete(draft, directors) {
    return directors.every((director) => {
        const answer = directorAnswer(draft, director);
        if (answer.mode === 'already') return true;
        return answer.mode === 'enter' && isValidPersonalCode(answer.code);
    });
}

function identityStarted(draft, directors) {
    return directors.some((director) => Boolean(directorAnswer(draft, director).mode));
}

/**
 * Status for each task. `pay` unlocks when tasks 1–4 are complete; `submit` unlocks
 * when the order is paid.
 */
export function taskStates({
    draft,
    directors = [],
    isPaid = false,
    changesSupported = false,
} = {}) {
    const merged = { ...emptyDraft(), ...(draft || {}) };
    const corporate = hasCorporateDirector(directors);
    const states = {};

    if (merged.changed === true) {
        states.details = changesSupported ? TASK_STATUS.IN_PROGRESS : TASK_STATUS.CANNOT_START;
    } else if (merged.changed === false) {
        states.details = TASK_STATUS.COMPLETED;
    } else {
        states.details = TASK_STATUS.NOT_STARTED;
    }

    if (corporate) {
        states.identity = TASK_STATUS.CANNOT_START;
    } else if (directors.length === 0) {
        states.identity = TASK_STATUS.NOT_STARTED;
    } else if (identityComplete(merged, directors)) {
        states.identity = TASK_STATUS.COMPLETED;
    } else if (identityStarted(merged, directors)) {
        states.identity = TASK_STATUS.IN_PROGRESS;
    } else {
        states.identity = TASK_STATUS.NOT_STARTED;
    }

    const emailFilled = Boolean(String(merged.registeredEmail || '').trim());
    const emailDone = isEmail(merged.registeredEmail) && merged.registeredEmailConfirmed === true;
    states.email = emailDone
        ? TASK_STATUS.COMPLETED
        : emailFilled || merged.registeredEmailConfirmed
          ? TASK_STATUS.IN_PROGRESS
          : TASK_STATUS.NOT_STARTED;

    const declarations = merged.declarations || {};
    const anyDeclaration = Boolean(declarations.lawful || declarations.s853a || declarations.authority);
    const allDeclarations = Boolean(declarations.lawful && declarations.s853a && declarations.authority);
    states.declarations = allDeclarations
        ? TASK_STATUS.COMPLETED
        : anyDeclaration
          ? TASK_STATUS.IN_PROGRESS
          : TASK_STATUS.NOT_STARTED;

    const firstFourDone = ['details', 'identity', 'email', 'declarations'].every(
        (id) => states[id] === TASK_STATUS.COMPLETED
    );
    states.pay = !firstFourDone
        ? TASK_STATUS.CANNOT_START
        : isPaid
          ? TASK_STATUS.COMPLETED
          : TASK_STATUS.NOT_STARTED;

    states.submit = isPaid ? TASK_STATUS.NOT_STARTED : TASK_STATUS.CANNOT_START;

    return states;
}

/** The first task that is not finished, for the "Continue" button. */
export function nextTask(states) {
    return (
        TASK_ORDER.find(
            (id) =>
                states?.[id] !== TASK_STATUS.COMPLETED && states?.[id] !== TASK_STATUS.CANNOT_START
        ) || 'pay'
    );
}

/** True when every answer needed before payment has been given. */
export function canStartPayment(states) {
    return states?.pay === TASK_STATUS.NOT_STARTED || states?.pay === TASK_STATUS.COMPLETED;
}

// ─────────────────────────── server-side check ───────────────────────────

const MESSAGES = {
    details:
        'Confirm whether the company details have changed since the last confirmation statement.',
    detailsBlocked:
        'This service only files statements where nothing has changed. Contact us before paying.',
    identity: 'Give a personal code, or confirm it has already been given, for every director.',
    identityCorporate: 'We cannot file for a company with a corporate director yet. Please contact us.',
    email: 'Enter a registered email address and confirm that it is monitored.',
    declarations: 'All three declarations must be confirmed before paying.',
};

/**
 * Re-run the task rules against whatever the browser sent. Returns per-task errors so
 * the API can refuse a submission that was never completed.
 */
export function validateSubmission({ draft, directors = [], changesSupported = false } = {}) {
    const states = taskStates({ draft, directors, changesSupported });
    const errors = {};
    const corporate = hasCorporateDirector(directors);

    if (states.details !== TASK_STATUS.COMPLETED) {
        errors.details = states.details === TASK_STATUS.CANNOT_START
            ? MESSAGES.detailsBlocked
            : MESSAGES.details;
    }
    if (states.identity !== TASK_STATUS.COMPLETED) {
        errors.identity = corporate ? MESSAGES.identityCorporate : MESSAGES.identity;
    }
    if (states.email !== TASK_STATUS.COMPLETED) errors.email = MESSAGES.email;
    if (states.declarations !== TASK_STATUS.COMPLETED) errors.declarations = MESSAGES.declarations;

    return { ok: Object.keys(errors).length === 0, errors, states };
}

// ─────────────────────────── PSC follow-up ───────────────────────────

const TITLES = new Set([
    'mr',
    'mrs',
    'miss',
    'ms',
    'dr',
    'prof',
    'sir',
    'dame',
    'lord',
    'lady',
    'rev',
    'capt',
]);

/** Lowercase, drop titles and punctuation, sort the words: "SMITH, Jane" == "Jane Smith". */
export function normalisePersonName(name) {
    return personNameParts(name).tokens.slice().sort().join(' ');
}

/**
 * Split a name into first and last parts. Companies House writes "SURNAME, First";
 * PSC names are usually "First Last". The comma decides which way round it is, and
 * titles are dropped.
 */
function personNameParts(name) {
    const raw = String(name ?? '')
        .toLowerCase()
        .replace(/[^a-z\s,]/g, ' ');

    const ordered = raw.includes(',')
        ? (() => {
              const [surname, ...rest] = raw.split(',');
              return [...rest.join(' ').split(/\s+/), surname];
          })()
        : raw.split(/\s+/);

    const tokens = ordered.filter(Boolean).filter((token) => !TITLES.has(token));
    return {
        tokens,
        first: tokens[0] || '',
        last: tokens.length > 0 ? tokens[tokens.length - 1] : '',
    };
}

/**
 * Which PSCs look like this director.
 * `certain` = the names match exactly once normalised, `possible` = the surname and a
 * first name initial match, which is too weak to state as fact.
 */
export function matchPsc(directorName, pscs = []) {
    const target = normalisePersonName(directorName);
    if (!target) return { certainty: null, psc: null };

    const exact = pscs.find((psc) => normalisePersonName(psc.name) === target);
    if (exact) return { certainty: 'certain', psc: exact };

    const targetTokens = personNameParts(directorName);
    if (!targetTokens.last) return { certainty: null, psc: null };

    // Same surname and same first initial: "J Doe" against "John Doe". Too weak to
    // state as fact, strong enough to warn about.
    const possible = pscs.find((psc) => {
        const parts = personNameParts(psc.name);
        return (
            parts.last === targetTokens.last &&
            Boolean(parts.first) &&
            parts.first[0] === targetTokens.first[0]
        );
    });

    return possible ? { certainty: 'possible', psc: possible } : { certainty: null, psc: null };
}

/** Every director that may also need to act as a PSC. */
export function pscFollowUps(directors = [], pscs = []) {
    return directors
        .map((director) => ({ director, ...matchPsc(director.name, pscs) }))
        .filter((entry) => entry.certainty !== null);
}

// ─────────────────────────── outcomes ───────────────────────────

/**
 * Turn whatever Companies House said into something a director can act on.
 * Never echo the raw reason: it is staff-only (`cs01_orders.rejection_reason`).
 */
export function describeRejection(rawReason) {
    const text = String(rawReason ?? '').toLowerCase();

    if (/personal code|identity verification|verification details/.test(text)) {
        return "Companies House did not accept a director's personal code. Check each code against the director's own letter or email and try again.";
    }
    if (/authentication|authorisation|auth code|502/.test(text)) {
        return "Companies House did not accept the company authentication code. Check the code letter carefully before trying again.";
    }
    if (/already filed|duplicate/.test(text)) {
        return 'Companies House already has a statement for this period. Nothing further is needed.';
    }
    return 'Companies House did not accept the statement. Check the details and try again, or contact us and we will help.';
}

/** True when the register has moved on, i.e. the statement we filed is on record. */
export function isAccepted(company, order) {
    if (order?.filing_status === 'accepted') return true;
    if (order?.filing_status !== 'submitted') return false;

    const madeUpTo = company?.confirmation_statement?.last_made_up_to;
    if (!madeUpTo || !order?.confirmation_date) return false;
    return String(madeUpTo) >= String(order.confirmation_date);
}

/** Copy the payload for a log line with the codes removed. */
export function redactFilingPayload(payload) {
    const clone = JSON.parse(JSON.stringify(payload ?? {}));

    if (clone.authentication_code) clone.authentication_code = '[redacted]';
    if (Array.isArray(clone.directors)) {
        clone.directors = clone.directors.map((director) =>
            director && director.personal_code
                ? { ...director, personal_code: '[redacted]' }
                : director
        );
    }
    return clone;
}

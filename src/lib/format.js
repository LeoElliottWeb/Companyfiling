// Presentation helpers shared by the portal's views. Pure functions, so they can be
// tested without a browser and reused by the CS01 flow.

const MONTHS = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
];

/** "11 December 2026" — the date style used everywhere on the site. */
export function formatDate(value) {
    if (!value) return 'Not available';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);

    return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

export function formatAddress(address) {
    if (!address) return 'Not available';
    return [
        address.premises,
        address.address_line_1,
        address.address_line_2,
        address.locality,
        address.region,
        address.postal_code,
        address.country,
    ]
        .filter(Boolean)
        .join(', ');
}

/** "corporate-director" -> "Corporate Director". */
export function formatStatus(status) {
    if (!status) return 'Unknown';
    return String(status)
        .replace(/-/g, ' ')
        .replace(/\b\w/g, (character) => character.toUpperCase());
}

/** "SMITH" -> "Smith", "O`BRIEN" -> "O`Brien". */
function titleCase(value) {
    return String(value)
        .trim()
        .toLowerCase()
        .replace(/\b\w/g, (character) => character.toUpperCase());
}

/** "SMITH, Jane" -> "Jane Smith". */
export function formatOfficerName(name) {
    if (!name) return '';
    if (!String(name).includes(',')) return String(name);

    const [surname, ...rest] = String(name).split(',');
    const firstNames = rest.join(',').trim();
    return `${firstNames} ${titleCase(surname)}`.trim();
}

export function formatCurrency(amountGBP) {
    const value = Number(amountGBP);
    if (amountGBP === null || amountGBP === undefined || Number.isNaN(value)) return '—';
    return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(value);
}

function startOfDay(date) {
    const copy = new Date(date);
    copy.setHours(0, 0, 0, 0);
    return copy;
}

/** Due within the next three months, counting from today. */
export function isDueWithinThreeMonths(value, today = new Date()) {
    if (!value) return false;
    const due = new Date(value);
    if (Number.isNaN(due.getTime())) return false;

    const from = startOfDay(today);
    const limit = startOfDay(today);
    limit.setMonth(limit.getMonth() + 3);

    return startOfDay(due) <= limit && startOfDay(due) >= from;
}

export function isOverdue(value, today = new Date()) {
    if (!value) return false;
    const due = new Date(value);
    if (Number.isNaN(due.getTime())) return false;
    return startOfDay(due) < startOfDay(today);
}

/**
 * Corporation Tax payment and return dates from an accounting period end.
 * An estimate: clearly labelled as one wherever it is shown.
 */
export function estimatedCorpTaxDates(madeUpTo) {
    if (!madeUpTo || typeof madeUpTo !== 'string') return { paymentDue: null, returnDue: null };

    const parts = madeUpTo.split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return { paymentDue: null, returnDue: null };

    const [year, month, day] = parts;
    const lastDayOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

    const payment = day === lastDayOfMonth
        ? new Date(Date.UTC(year, month + 9, 1))
        : new Date(Date.UTC(year, month - 1 + 9, day + 1));
    const returnDate = day === lastDayOfMonth
        ? new Date(Date.UTC(year + 1, month, 0))
        : new Date(Date.UTC(year + 1, month - 1, day));

    return {
        paymentDue: payment.toISOString().split('T')[0],
        returnDue: returnDate.toISOString().split('T')[0],
    };
}

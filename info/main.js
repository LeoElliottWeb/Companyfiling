// Landing page behaviour: the company combobox and the honest cost comparison.
//
// The form works without this file: it is a GET form to /client with `company_number`
// and `email`, which is exactly the stable deep link. This script only upgrades it.

const SEARCH_URL = '/api/ch/search/companies';
const COMPANY_URL = '/api/ch/company/';
const DEBOUNCE_MS = 250;

const form = document.getElementById('company-search');
const input = document.getElementById('company-input');
const listbox = document.getElementById('company-listbox');
const status = document.getElementById('search-status');
const chosen = document.getElementById('company-chosen');
const email = document.getElementById('email-input');

let timer = null;
let options = [];
let activeIndex = -1;
let latestRequest = 0;

function announce(message) {
    if (status) status.textContent = message;
}

function closeList() {
    listbox.innerHTML = '';
    listbox.hidden = true;
    options = [];
    activeIndex = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
}

function optionId(index) {
    return `company-option-${index}`;
}

function highlight(index) {
    if (!options.length) return;

    const next = (index + options.length) % options.length;
    activeIndex = next;

    [...listbox.children].forEach((node, position) => {
        node.setAttribute('aria-selected', position === next ? 'true' : 'false');
    });
    input.setAttribute('aria-activedescendant', optionId(next));
}

function renderOptions(items) {
    options = items;
    activeIndex = -1;
    listbox.innerHTML = '';

    items.forEach((item, index) => {
        const name = document.createElement('span');
        name.textContent = item.title || item.company_name || 'Company';

        const meta = document.createElement('span');
        meta.className = 'cf-option-meta';
        meta.textContent = [item.company_number, item.company_status, (item.address_snippet || '').split('\n')[0]]
            .filter(Boolean)
            .join(' · ');

        const option = document.createElement('li');
        option.className = 'cf-option';
        option.id = optionId(index);
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        option.append(name, meta);

        // mousedown beats blur, so the click is not lost when the input loses focus.
        option.addEventListener('mousedown', (event) => {
            event.preventDefault();
            choose(item);
        });

        listbox.append(option);
    });

    listbox.hidden = items.length === 0;
    input.setAttribute('aria-expanded', items.length > 0 ? 'true' : 'false');
}

async function search(term) {
    const requestId = (latestRequest += 1);
    announce('Searching the register…');

    try {
        const response = await fetch(
            `${SEARCH_URL}?q=${encodeURIComponent(term)}&items_per_page=5`,
            { headers: { Accept: 'application/json' } }
        );
        if (!response.ok) throw new Error(`search failed: ${response.status}`);

        const data = await response.json();
        if (requestId !== latestRequest) return; // a newer keystroke won

        const items = Array.isArray(data.items) ? data.items : [];
        if (items.length === 0) {
            closeList();
            announce('No company found with that name. Try the company number instead.');
            return;
        }

        renderOptions(items);
        announce(`${items.length} companies found. Use the arrow keys to pick one.`);
    } catch (error) {
        closeList();
        announce('We could not search the register just now. You can still type your company number.');
    }
}

async function choose(item) {
    const number = String(item.company_number || '').trim().toUpperCase();
    if (!number) return;

    input.value = number;
    closeList();
    announce('');
    chosen.hidden = false;
    chosen.innerHTML = '';
    renderChosen({ name: item.title || item.company_name || 'Company', number, status: item.company_status });

    try {
        const response = await fetch(`${COMPANY_URL}${encodeURIComponent(number)}`, {
            headers: { Accept: 'application/json' },
        });
        if (!response.ok) return;

        const profile = await response.json();
        renderChosen({
            name: profile.company_name || item.title,
            number,
            status: profile.company_status,
            nextMadeUpTo: profile.confirmation_statement?.next_made_up_to,
            nextDue: profile.confirmation_statement?.next_due,
        });
    } catch {
        // The card already shows the essentials; the portal re-reads the register.
    }

    email?.focus();
}

function renderChosen({ name, number, status, nextMadeUpTo, nextDue }) {
    const title = document.createElement('strong');
    title.textContent = name;

    const facts = [number, status].filter(Boolean).join(' · ');

    const meta = document.createElement('span');
    meta.textContent = facts;

    chosen.append(title, meta);

    if (nextMadeUpTo || nextDue) {
        const dates = document.createElement('span');
        dates.className = 'cf-option-meta';
        dates.textContent = [
            nextMadeUpTo ? `Confirmation date ${formatDate(nextMadeUpTo)}` : null,
            nextDue ? `deadline ${formatDate(nextDue)}` : null,
        ]
            .filter(Boolean)
            .join(' · ');
        chosen.append(dates);
    }
}

function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

if (form && input && listbox) {
    input.addEventListener('input', () => {
        const term = input.value.trim();
        clearTimeout(timer);

        if (term.length < 2) {
            closeList();
            announce('');
            return;
        }

        timer = setTimeout(() => search(term), DEBOUNCE_MS);
    });

    input.addEventListener('keydown', (event) => {
        if (listbox.hidden) return;

        if (event.key === 'ArrowDown') {
            event.preventDefault();
            highlight(activeIndex + 1);
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            highlight(activeIndex - 1);
        } else if (event.key === 'Enter' && activeIndex >= 0) {
            event.preventDefault();
            choose(options[activeIndex]);
        } else if (event.key === 'Escape') {
            closeList();
            announce('');
        }
    });

    input.addEventListener('blur', () => {
        // A short delay lets a mousedown on an option land first.
        setTimeout(closeList, 120);
    });

    form.addEventListener('submit', (event) => {
        const number = input.value.trim();

        if (!/^[A-Za-z0-9]{6,8}$/.test(number)) {
            event.preventDefault();
            announce('Choose your company from the list, or type its company number.');
            input.focus();
            return;
        }
        if (!email?.value.trim().includes('@')) {
            event.preventDefault();
            announce('Enter the email address we should send your sign-in code to.');
            email?.focus();
        }
    });
}

// ─── Cost comparison ───

const countInput = document.getElementById('company-count');
const feeInput = document.getElementById('current-fee');
const currentCell = document.getElementById('cost-current');
const usCell = document.getElementById('cost-us');
const directCell = document.getElementById('cost-direct');

const money = new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
    maximumFractionDigits: 0,
});

function number(value, min, max, fallback) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(Math.max(Math.round(parsed), min), max);
}

function updateCosts() {
    const companies = number(countInput?.value, 1, 500, 1);
    const fee = number(feeInput?.value, 0, 2000, 75);

    if (currentCell) currentCell.textContent = money.format(companies * fee);
    if (usCell) usCell.textContent = money.format(companies * 75);
    if (directCell) directCell.textContent = money.format(companies * 50);
}

if (countInput && feeInput) {
    countInput.addEventListener('input', updateCosts);
    feeInput.addEventListener('input', updateCosts);
    updateCosts();
}

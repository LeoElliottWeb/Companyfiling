// The one footer used by the landing page, the legal pages and the portal.
//
// It is built from BUSINESS, so a fact the owner has not supplied simply disappears
// instead of leaving a label with nothing after it. A missing *required* fact shows as
// an [OWNER: …] marker, which `STRICT_CONTENT=1 npm run check:content` refuses to ship.

import { BUSINESS, fact, isKnown } from './business.js';
import { fmt } from './copy.js';
import { escapeHtml } from '../lib/html.js';

export const LEGAL_LINKS = [
    { href: '/privacy', label: 'Privacy' },
    { href: '/terms', label: 'Terms' },
    { href: '/complaints', label: 'Complaints' },
    { href: '/cookies', label: 'Cookies' },
    { href: '/accessibility', label: 'Accessibility' },
];

/**
 * "NoirSoft Ltd, registered in England and Wales, company number 12345678, registered
 * office 1 Example Street, London". Only the parts we actually know.
 */
export function registeredLine() {
    const parts = [];

    if (isKnown('legalName')) parts.push(String(fact('legalName')));
    if (isKnown('placeOfRegistration')) parts.push(`registered in ${fact('placeOfRegistration')}`);
    if (isKnown('companyNumber')) parts.push(`company number ${fact('companyNumber')}`);
    if (isKnown('registeredOffice')) parts.push(`registered office ${fact('registeredOffice')}`);

    return parts.join(', ');
}

/** The legal/trading disclosures that the footer must carry. */
export function footerFacts() {
    return {
        registered: registeredLine(),
        vatNumber: isKnown('vat.number') ? String(fact('vat.number')) : null,
        icoNumber: isKnown('icoRegistrationNumber') ? String(fact('icoRegistrationNumber')) : null,
        notGov: fmt('notGov', { legalName: BUSINESS.legalName }),
        supportEmail: isKnown('supportEmail') ? String(fact('supportEmail')) : null,
        supportPhone: isKnown('supportPhone') ? String(fact('supportPhone')) : null,
        supportHours: isKnown('supportHours') ? String(fact('supportHours')) : null,
        responseTime: isKnown('responseTime') ? String(fact('responseTime')) : null,
        contactMarker: isKnown('supportEmail') ? null : '[OWNER: support email address]',
        links: LEGAL_LINKS,
    };
}

/** The same footer as HTML, for the pages Vite does not render with React. */
export function renderFooterHtml() {
    const facts = footerFacts();
    const escape = escapeHtml;

    const lines = [];
    if (facts.registered) {
        lines.push(`<p class="cf-footer-line">${escape(facts.registered)}</p>`);
    }
    if (facts.vatNumber) {
        lines.push(`<p class="cf-footer-line">VAT registration number ${escape(facts.vatNumber)}</p>`);
    }
    if (facts.icoNumber) {
        lines.push(
            `<p class="cf-footer-line">Registered with the Information Commissioner's Office, reference ${escape(facts.icoNumber)}</p>`
        );
    }

    const contact = [
        facts.supportEmail ? `<a href="mailto:${escape(facts.supportEmail)}">${escape(facts.supportEmail)}</a>` : facts.contactMarker,
        facts.supportPhone ? escape(facts.supportPhone) : null,
        facts.supportHours ? escape(facts.supportHours) : null,
        facts.responseTime ? `We aim to reply ${escape(facts.responseTime)}.` : null,
    ].filter(Boolean);

    const links = facts.links
        .map((link) => `<a href="${escape(link.href)}">${escape(link.label)}</a>`)
        .join('');

    return `
<footer class="cf-footer">
  <div class="cf-footer-inner">
    <p class="cf-footer-line cf-footer-notgov">${escape(facts.notGov)}</p>
    ${lines.join('\n    ')}
    <p class="cf-footer-line">Contact: ${contact.join(' · ')}</p>
    <nav class="cf-footer-nav" aria-label="Legal and contact pages">
      ${links}<a href="/info#about">About</a>
    </nav>
  </div>
</footer>`.trim();
}

// Structured data for the landing page.
//
// Only facts we actually hold go in: a missing value is left out entirely rather than
// emitted as "", null or a placeholder.

import { BUSINESS, fact, isKnown } from './business.js';
import { faqItems } from './faq.js';

const SITE = 'https://www.companyfiling.online';

export function organizationJsonLd() {
    const organization = {
        '@context': 'https://schema.org',
        '@type': 'Organization',
        '@id': `${SITE}/#organisation`,
        name: BUSINESS.tradingName,
        url: SITE,
        description: 'UK confirmation statement (CS01) filing service.',
        areaServed: 'GB',
    };

    if (isKnown('legalName')) organization.legalName = String(fact('legalName'));
    if (isKnown('companyNumber')) organization.identifier = String(fact('companyNumber'));
    if (isKnown('supportEmail')) {
        organization.email = String(fact('supportEmail'));
        organization.contactPoint = [
            {
                '@type': 'ContactPoint',
                contactType: 'customer support',
                email: String(fact('supportEmail')),
                ...(isKnown('supportPhone') ? { telephone: String(fact('supportPhone')) } : {}),
                ...(isKnown('supportHours') ? { hoursAvailable: String(fact('supportHours')) } : {}),
            },
        ];
    } else if (isKnown('supportPhone')) {
        organization.telephone = String(fact('supportPhone'));
    }
    if (isKnown('registeredOffice')) {
        organization.address = { '@type': 'PostalAddress', streetAddress: String(fact('registeredOffice')) };
    }
    if (isKnown('vat.number')) organization.vatID = String(fact('vat.number'));

    return organization;
}

export function faqJsonLd(items = faqItems()) {
    return {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: items.map((item) => ({
            '@type': 'Question',
            name: item.q,
            acceptedAnswer: { '@type': 'Answer', text: item.a },
        })),
    };
}

/** Both blocks as script tags. `<` is escaped so a value can never close the tag. */
export function renderJsonLd() {
    return [organizationJsonLd(), faqJsonLd()]
        .map(
            (block) =>
                `<script type="application/ld+json">${JSON.stringify(block).replace(/</g, '\\u003c')}</script>`
        )
        .join('\n');
}

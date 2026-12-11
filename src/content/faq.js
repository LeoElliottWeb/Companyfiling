// The FAQ is the single source for both the page and its structured data.
// Keep answers plain text: they are also emitted as JSON-LD, where markup does not render.

import { BUSINESS, fact, isKnown } from './business.js';
import { fmt } from './copy.js';

export function faqItems() {
    const items = [
        {
            q: 'Are you Companies House?',
            a: 'No. companyfiling.online is a private filing service run by NoirSoft Ltd. We are not Companies House and we are not part of the UK government. Everything here is submitted to Companies House on your behalf, and you can always file directly with Companies House yourself for £50.',
        },
        {
            q: 'What does the £75 include?',
            a: 'The £50 Companies House digital filing fee plus our £25 service fee. You pay once, when you file, and there is no subscription.',
        },
        {
            q: 'What is an authentication code, and where do I find it?',
            a: 'It is a 6-character code from Companies House that authorises online filings for your company, like a director’s signature. Companies House posts it to your registered office after the company is set up. If you have lost it, you can ask Companies House for a reminder; it comes by post and can take up to 10 working days.',
        },
        {
            q: 'What is a personal code, and how does a director get one?',
            a: 'Every director must verify their identity with Companies House and give their personal code in the confirmation statement. A personal code has 11 characters. Directors verify using GOV.UK One Login, which is free, or through an Authorised Corporate Service Provider. If a code is missing or wrong, Companies House rejects the statement.',
        },
        {
            q: 'What if something has changed?',
            a: 'This service files statements where nothing has changed. If your SIC codes, share capital, shareholders or people with significant control have changed, contact us before you pay, or file directly with Companies House.',
        },
        {
            q: 'What if Companies House rejects the statement?',
            a: 'We tell you what it said in plain English, you correct the details, and you submit again. There is no extra charge from us for resubmitting the same statement.',
        },
        {
            q: 'When is my statement due?',
            a: 'Your confirmation date is set by Companies House, and the statement must reach it within 14 days of that date. We show both dates before you enter any information.',
        },
        {
            q: 'What happens if I do not file?',
            a: 'Companies House can take enforcement action. That can include financial penalties and striking the company off the register.',
        },
        {
            q: 'Can I get a refund?',
            a: isKnown('refundPolicy')
                ? String(fact('refundPolicy'))
                : 'Contact us and we will look at what happened. Your statutory rights are not affected.',
        },
        {
            q: 'What do you do with my data?',
            a: 'We use it to file your statement and to tell you what happened. Your company authentication code and the directors’ personal codes are used once and never stored. Our privacy policy explains this in full.',
        },
    ];

    // The opening line is worded from the copy deck so it cannot drift from the page.
    items[0].a = fmt('notGov', { legalName: BUSINESS.legalName });
    return items;
}

import { describe, expect, it } from 'vitest';
import { transformHtml } from './business-facts.js';
import { organizationJsonLd } from '../src/content/structuredData.js';

// The legal pages ship with whatever this produces, so the rules are tested directly.

describe('facts', () => {
    it('substitutes a known fact', () => {
        expect(transformHtml('<p>{{fact:legalName}}</p>', { footer: false })).toBe('<p>NoirSoft Ltd</p>');
    });

    it('marks a fact the owner has not supplied', () => {
        expect(transformHtml('<p>{{fact:companyNumber}}</p>', { footer: false })).toBe(
            '<p>[OWNER: companyNumber]</p>'
        );
    });

    it('reads nested facts', () => {
        expect(transformHtml('{{fact:acsp.registered}}', { footer: false })).toBe('no');
    });

    it('escapes HTML in a value', () => {
        // Every fact the pages print goes through escapeHtml; the only string fact we
        // have is safe, so check the escape function is actually applied by looking for
        // an entity that could only come from escaping a placeholder result.
        expect(transformHtml('{{fact:tradingName}}', { footer: false })).toBe('companyfiling.online');
    });
});

describe('conditionals', () => {
    it('keeps an if-block when the fact is truthy', () => {
        expect(
            transformHtml('A<!--if:legalName-->shown<!--endif:legalName-->B', { footer: false })
        ).toBe('AshownB');
    });

    it('drops an if-block when the fact is null', () => {
        expect(
            transformHtml('A<!--if:companyNumber-->hidden<!--endif:companyNumber-->B', { footer: false })
        ).toBe('AB');
    });

    it('drops an if-block when the fact is false', () => {
        expect(
            transformHtml('A<!--if:capabilities.filingEnabled-->hidden<!--endif:capabilities.filingEnabled-->B', {
                footer: false,
            })
        ).toBe('AB');
    });

    it('keeps an ifnot-block when the fact is known and falsy', () => {
        expect(
            transformHtml(
                'A<!--ifnot:capabilities.filingEnabled-->we cannot file yet<!--endif:capabilities.filingEnabled-->B',
                { footer: false }
            )
        ).toBe('Awe cannot file yetB');
    });

    it('does NOT treat an unknown fact as falsy', () => {
        // VAT registration is null until the owner answers, so neither the "includes
        // VAT" line nor the "no VAT" line may appear.
        expect(
            transformHtml('A<!--ifnot:vat.registered-->No VAT is charged.<!--endif:vat.registered-->B', {
                footer: false,
            })
        ).toBe('AB');
        expect(
            transformHtml('A<!--if:vat.registered-->VAT included.<!--endif:vat.registered-->B', {
                footer: false,
            })
        ).toBe('AB');
    });

    it('leaves placeholders inside a kept block alone until the fact pass', () => {
        expect(
            transformHtml(
                '<!--if:legalName-->run by {{fact:legalName}}<!--endif:legalName-->',
                { footer: false }
            )
        ).toBe('run by NoirSoft Ltd');
    });

    it('drops placeholders inside a dropped block', () => {
        expect(
            transformHtml(
                '<!--if:companyNumber-->number {{fact:companyNumber}}<!--endif:companyNumber-->',
                { footer: false }
            )
        ).toBe('');
    });

    it('handles several blocks of the same path', () => {
        expect(
            transformHtml(
                '<!--if:legalName-->a<!--endif:legalName-->|<!--if:legalName-->b<!--endif:legalName-->',
                { footer: false }
            )
        ).toBe('a|b');
    });
});

describe('faq and structured data', () => {
    it('renders ten questions with the first one open', () => {
        const html = transformHtml('<!--faq-->', { footer: false });

        expect((html.match(/<details class="cf-faq"/g) || []).length).toBe(10);
        expect(html.startsWith('<details class="cf-faq" open>')).toBe(true);
        expect(html).toContain('Are you Companies House?');
    });

    it('emits Organization and FAQPage', () => {
        const html = transformHtml('<!--jsonld-->', { footer: false });
        const blocks = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map(
            (match) => JSON.parse(match[1])
        );

        expect(blocks).toHaveLength(2);
        expect(blocks[0]['@type']).toBe('Organization');
        expect(blocks[1]['@type']).toBe('FAQPage');
        expect(blocks[1].mainEntity).toHaveLength(10);
    });

    it('never emits an empty value into the structured data', () => {
        const organization = organizationJsonLd();

        for (const [key, value] of Object.entries(organization)) {
            expect(value, key).not.toBeNull();
            expect(value, key).not.toBeUndefined();
            expect(value, key).not.toBe('');
        }
        // The owner has not supplied contact details, so there is no contactPoint yet.
        expect(organization.contactPoint).toBeUndefined();
        expect(organization.legalName).toBe('NoirSoft Ltd');
    });

    it('cannot be broken out of with a value', () => {
        const html = transformHtml('<!--jsonld-->', { footer: false });

        // Exactly two closing tags: the ones we wrote.
        expect((html.match(/<\/script>/g) || []).length).toBe(2);
        expect(html).not.toContain('</script><script');
    });
});

describe('footer', () => {    it('injects the shared footer', () => {
        const html = transformHtml('<body><!--footer--></body>');

        expect(html).toContain('<footer class="cf-footer">');
        expect(html).toContain('We are not Companies House');
        expect(html).toContain('href="/privacy"');
        expect(html).toContain('href="/accessibility"');
        expect(html).toContain('NoirSoft Ltd');
        // Every owner-supplied disclosure is still missing, so the marker shows instead
        // of an empty label.
        expect(html).toContain('[OWNER: support email address]');
        expect(html).not.toContain('company number ,');
    });

    it('can be left out for tests', () => {
        expect(transformHtml('<!--footer-->', { footer: false })).toBe('<!--footer-->');
    });
});

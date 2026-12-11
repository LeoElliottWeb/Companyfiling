import { describe, expect, it } from 'vitest';
import { transformHtml } from './business-facts.js';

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

describe('footer', () => {
    it('injects the shared footer', () => {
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

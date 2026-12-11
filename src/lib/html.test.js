import { describe, expect, it } from 'vitest';
import { escapeHtml } from './html.js';

describe('escapeHtml', () => {
    it('escapes the five characters that can break out of text or an attribute', () => {
        expect(escapeHtml(`<script>alert("x")</script>`)).toBe(
            '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;'
        );
        expect(escapeHtml("O'Brien & Sons")).toBe('O&#39;Brien &amp; Sons');
    });

    it('leaves ordinary text alone', () => {
        expect(escapeHtml('Example Trading Ltd')).toBe('Example Trading Ltd');
        expect(escapeHtml('£75')).toBe('£75');
    });

    it('turns null, undefined and numbers into safe text', () => {
        expect(escapeHtml(null)).toBe('');
        expect(escapeHtml(undefined)).toBe('');
        expect(escapeHtml(0)).toBe('0');
    });

    it('is safe to apply twice only once', () => {
        expect(escapeHtml(escapeHtml('<b>'))).toBe('&amp;lt;b&amp;gt;');
    });
});

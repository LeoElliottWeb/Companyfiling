// Escape values that are interpolated into HTML (emails, generated pages).
// Everything that comes from a user or from the Companies House API goes through here.
const HTML_ENTITIES = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
};

/**
 * Escape a value for use in HTML text or a quoted attribute.
 * Null and undefined become an empty string, everything else is stringified first.
 */
export function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"']/g, (char) => HTML_ENTITIES[char]);
}

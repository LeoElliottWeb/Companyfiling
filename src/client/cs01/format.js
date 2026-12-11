// Small formatting helpers shared by the CS01 steps, so a date or an address looks the
// same everywhere in the flow.

export function formatDateOf(value) {
    if (!value) return 'Not available';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function formatAddressOf(address) {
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

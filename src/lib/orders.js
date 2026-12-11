// Which order is "the one you are looking at", and is it paid?
//
// The portal shows the order for the statement currently due. Matching on the
// confirmation date keeps a paid order from last year from unlocking this year's
// filing; falling back to the newest order means a paid order is never hidden.

/**
 * @param {Array} orders  rows from /api/portal?action=profile
 * @param {object} profile the Companies House company object from the same response
 */
export function pickCurrentOrder(orders, profile) {
    if (!Array.isArray(orders) || orders.length === 0) return null;

    const madeUpTo = profile?.confirmation_statement?.next_made_up_to;
    const matching = madeUpTo
        ? orders.find((order) => order.confirmation_date === madeUpTo)
        : null;

    return matching || orders[0];
}

/** True only when the server says the order for the current statement is paid. */
export function hasPaidOrder(profile) {
    return pickCurrentOrder(profile?.orders, profile?.company)?.payment_status === 'paid';
}

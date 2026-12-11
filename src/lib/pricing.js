// What the customer pays, and where that money goes.
//
// £75 in total = £50 Companies House confirmation statement fee + £25 service fee.
// The digital CS01 fee rose from £34 to £50 on 1 February 2026 (the paper fee is
// £110), so the statutory part is a fact about the registrar, not our margin.

/** The Companies House digital filing fee for a confirmation statement, in pounds. */
export const STATUTORY_CS01_FEE_GBP = 50;

/** The price we charge for a full filing, in pounds. */
export const SERVICE_TOTAL_GBP = 75;

const toPence = (pounds) => Math.round(pounds * 100);
const toPounds = (pence) => pence / 100;

/**
 * Split a total price into the statutory fee and our service fee.
 *
 * Throws when the total is not a finite, non-negative number or when it does not
 * cover the statutory fee: a total below £50 would mean we are paying part of the
 * registrar's fee out of nowhere, which must never reach a checkout page.
 */
export function splitTotal(totalGBP) {
    if (typeof totalGBP !== 'number' || !Number.isFinite(totalGBP) || totalGBP < 0) {
        throw new Error(`Total must be a non-negative number, received: ${String(totalGBP)}`);
    }

    const total = toPence(totalGBP);
    const statutory = toPence(STATUTORY_CS01_FEE_GBP);

    if (total < statutory) {
        throw new Error(
            `Total £${toPounds(total)} is below the Companies House fee of £${STATUTORY_CS01_FEE_GBP}`
        );
    }

    return {
        statutory: toPounds(statutory),
        service: toPounds(total - statutory),
        total: toPounds(total),
    };
}

/** Format a money amount the way the copy deck does: £75, or £75.50 when needed. */
export function formatGBP(amountGBP) {
    const pence = Math.round(amountGBP * 100);
    if (!Number.isFinite(amountGBP) || Math.abs(amountGBP * 100 - pence) > 1e-6) {
        throw new Error(`Amount must have at most two decimals, received: ${amountGBP}`);
    }
    return pence % 100 === 0 ? `£${pence / 100}` : `£${(pence / 100).toFixed(2)}`;
}

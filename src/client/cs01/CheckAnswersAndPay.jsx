import React from 'react';
import { fmt } from '../../content/copy.js';
import { fact, isKnown } from '../../content/business.js';
import { TASK_TITLES } from '../../lib/cs01.js';
import { formatDateOf } from './format.js';

/** Task 5: every answer in one place, the price, and the payment button. */
export default function CheckAnswersAndPay({
    company,
    directors,
    draft,
    price,
    filingEnabled,
    paying,
    paymentError,
    onChange,
    onPay,
}) {
    const answers = draft.directors || {};
    const identity = directors
        .map((director) => {
            const answer = answers[director.name] || {};
            return `${director.name}: ${answer.mode === 'already' ? 'already given' : answer.mode === 'enter' ? 'code entered' : 'not answered'}`;
        })
        .join('; ');

    const rows = [
        {
            task: 'details',
            label: TASK_TITLES.details,
            value: draft.changed === false ? 'Nothing has changed' : 'Not confirmed',
        },
        { task: 'identity', label: TASK_TITLES.identity, value: identity || 'No directors listed' },
        {
            task: 'email',
            label: TASK_TITLES.email,
            value: `${draft.registeredEmail || 'Not given'}${draft.registeredEmailConfirmed ? ' (monitored)' : ''}`,
        },
        {
            task: 'declarations',
            label: TASK_TITLES.declarations,
            value: draft.declarations?.lawful && draft.declarations?.s853a && draft.declarations?.authority
                ? 'All three confirmed'
                : 'Not all confirmed',
        },
    ];

    const vatRegistered = fact('vat.registered');

    return (
        <section className="cf-card" aria-labelledby="task-pay-title">
            <h2 className="cf-card-title" id="task-pay-title">
                5. Check your answers and pay
            </h2>

            <dl className="cf-dl">
                <div className="cf-dl-row">
                    <dt>Company</dt>
                    <dd>
                        {company?.company_name} ({company?.company_number})
                    </dd>
                </div>
                <div className="cf-dl-row">
                    <dt>Confirmation date</dt>
                    <dd>{formatDateOf(company?.confirmation_statement?.next_made_up_to)}</dd>
                </div>

                {rows.map((row) => (
                    <div className="cf-dl-row" key={row.task}>
                        <dt>{row.label}</dt>
                        <dd>
                            {row.value}{' '}
                            <button type="button" className="cf-link-btn" onClick={() => onChange(row.task)}>
                                Change
                            </button>
                        </dd>
                    </div>
                ))}
            </dl>

            <div className="cf-price-box">
                <p className="cf-price-line">{fmt('priceLine')}</p>
                {vatRegistered === true && <p className="cf-muted-text">{fmt('vatRegistered')}</p>}
                {vatRegistered === false && <p className="cf-muted-text">{fmt('vatNotRegistered')}</p>}
                {isKnown('refundPolicy') && <p className="cf-muted-text">{fact('refundPolicy')}</p>}
                <p className="cf-muted-text">Secure payment by Stripe. We never see your card number.</p>
            </div>

            {paymentError && (
                <div className="cf-banner cf-banner-error" role="alert">
                    {paymentError}
                </div>
            )}

            {!filingEnabled && (
                <div className="cf-banner cf-banner-info" role="status">
                    We cannot submit statements to Companies House at the moment, so we are not taking
                    payment. Everything you have entered is saved in this tab, and we will let you know
                    as soon as we can file.
                </div>
            )}

            <div className="cf-card-actions">
                <button
                    type="button"
                    className="cf-btn cf-btn-emerald"
                    onClick={onPay}
                    disabled={!filingEnabled || paying}
                >
                    {paying ? 'Opening Stripe…' : `Pay £${price ?? 75} and continue`}
                </button>
            </div>
        </section>
    );
}

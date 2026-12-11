import React from 'react';
import { fmt } from '../../content/copy.js';
import { isEmail } from '../../lib/email.js';

/** Task 3: the registered email address Companies House can use. */
export default function RegisteredEmail({ draft, update, errors, onContinue }) {
    const valid = isEmail(draft.registeredEmail) && draft.registeredEmailConfirmed === true;

    return (
        <section className="cf-card" aria-labelledby="task-email-title">
            <h2 className="cf-card-title" id="task-email-title">
                3. Registered email address
            </h2>

            <p className="cf-card-desc">{fmt('reaWhat')}</p>

            {errors?.email && (
                <div className="cf-banner cf-banner-error" role="alert">
                    {errors.email}
                </div>
            )}

            <div className="cf-field">
                <label htmlFor="registered-email">Email address for the company</label>
                <input
                    id="registered-email"
                    className="cf-input"
                    type="email"
                    autoComplete="email"
                    value={draft.registeredEmail || ''}
                    onChange={(event) => update({ registeredEmail: event.target.value })}
                    placeholder="filings@yourcompany.co.uk"
                />
            </div>

            <label className="cf-checkbox">
                <input
                    type="checkbox"
                    checked={draft.registeredEmailConfirmed === true}
                    onChange={(event) => update({ registeredEmailConfirmed: event.target.checked })}
                />
                <span>
                    This address is monitored, and emails sent to it would come to the company’s
                    attention.
                </span>
            </label>

            <div className="cf-card-actions">
                <button type="button" className="cf-btn cf-btn-emerald" onClick={onContinue} disabled={!valid}>
                    Save and continue →
                </button>
            </div>
        </section>
    );
}

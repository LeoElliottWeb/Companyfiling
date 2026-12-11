import React from 'react';
import { fmt } from '../../content/copy.js';
import { formatDateOf } from './format.js';

/** Task 4: the three statements the filing rests on. */
export default function Declarations({ company, draft, update, errors, onContinue }) {
    const declarations = draft.declarations || {};
    const confirmationDate = formatDateOf(company?.confirmation_statement?.next_made_up_to);
    const complete = Boolean(declarations.lawful && declarations.s853a && declarations.authority);

    const set = (key) => (event) =>
        update({ declarations: { ...declarations, [key]: event.target.checked } });

    return (
        <section className="cf-card" aria-labelledby="task-declarations-title">
            <h2 className="cf-card-title" id="task-declarations-title">
                4. Declarations
            </h2>

            {errors?.declarations && (
                <div className="cf-banner cf-banner-error" role="alert">
                    {errors.declarations}
                </div>
            )}

            <label className="cf-checkbox">
                <input type="checkbox" checked={declarations.lawful === true} onChange={set('lawful')} />
                <span>{fmt('lawfulPurpose')}</span>
            </label>

            <label className="cf-checkbox">
                <input type="checkbox" checked={declarations.s853a === true} onChange={set('s853a')} />
                <span>{fmt('s853a', { date: confirmationDate })}</span>
            </label>

            <label className="cf-checkbox">
                <input type="checkbox" checked={declarations.authority === true} onChange={set('authority')} />
                <span>
                    {fmt('authority', { companyName: company?.company_name || 'the company' })}
                </span>
            </label>

            <div className="cf-card-actions">
                <button type="button" className="cf-btn cf-btn-emerald" onClick={onContinue} disabled={!complete}>
                    Save and continue →
                </button>
            </div>
        </section>
    );
}

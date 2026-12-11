import React from 'react';
import { fmt } from '../../content/copy.js';
import { fact, isKnown } from '../../content/business.js';
import { formatAddressOf, formatDateOf } from './format.js';

/** Task 1: show what the register holds, then ask whether anything has changed. */
export default function CheckCompanyDetails({
    company,
    directors,
    pscs,
    draft,
    update,
    errors,
    changesSupported,
    onContinue,
}) {
    const changed = draft.changed;
    const registerUrl = company?.company_number
        ? `https://find-and-update.company-information.service.gov.uk/company/${company.company_number}`
        : null;

    return (
        <section className="cf-card" aria-labelledby="task-details-title">
            <h2 className="cf-card-title" id="task-details-title">
                1. Check company details
            </h2>
            <p className="cf-card-desc">
                This is what Companies House currently holds.{' '}
                {registerUrl && (
                    <a href={registerUrl} target="_blank" rel="noreferrer">
                        See the public register
                    </a>
                )}
            </p>

            <dl className="cf-dl">
                <div className="cf-dl-row">
                    <dt>Company name</dt>
                    <dd>{company?.company_name || '—'}</dd>
                </div>
                <div className="cf-dl-row">
                    <dt>Company number</dt>
                    <dd>{company?.company_number || '—'}</dd>
                </div>
                <div className="cf-dl-row">
                    <dt>Registered office</dt>
                    <dd>{formatAddressOf(company?.registered_office_address)}</dd>
                </div>
                <div className="cf-dl-row">
                    <dt>Nature of business (SIC)</dt>
                    <dd>{(company?.sic_codes || []).join(', ') || 'Not listed'}</dd>
                </div>
                <div className="cf-dl-row">
                    <dt>Directors</dt>
                    <dd>{directors.map((director) => director.name).join('; ') || 'None on the register'}</dd>
                </div>
                <div className="cf-dl-row">
                    <dt>People with significant control</dt>
                    <dd>{pscs.map((psc) => psc.name).join('; ') || 'None listed'}</dd>
                </div>
                <div className="cf-dl-row">
                    <dt>Confirmation date</dt>
                    <dd>{formatDateOf(company?.confirmation_statement?.next_made_up_to)}</dd>
                </div>
            </dl>

            <fieldset className="cf-fieldset">
                <legend className="cf-legend">
                    Has any of this changed since the last confirmation statement? Also think about
                    share capital and shareholders.
                </legend>

                <label className="cf-radio">
                    <input
                        type="radio"
                        name="company-changed"
                        checked={changed === false}
                        onChange={() => update({ changed: false })}
                    />
                    <span>No, nothing has changed</span>
                </label>

                <label className="cf-radio">
                    <input
                        type="radio"
                        name="company-changed"
                        checked={changed === true}
                        onChange={() => update({ changed: true })}
                    />
                    <span>Yes, something has changed</span>
                </label>
            </fieldset>

            {errors?.details && (
                <div className="cf-banner cf-banner-error" role="alert">
                    {errors.details}
                </div>
            )}

            {changed === true && !changesSupported && (
                <div className="cf-banner cf-banner-error" role="alert">
                    {fmt('noChangesOnly')}{' '}
                    {isKnown('supportEmail') && (
                        <a href={`mailto:${fact('supportEmail')}`}>Contact us</a>
                    )}
                </div>
            )}

            {changed === false && !changesSupported && (
                <p className="cf-muted-text">{fmt('noChangesOnly')}</p>
            )}

            <div className="cf-card-actions">
                <button
                    type="button"
                    className="cf-btn cf-btn-emerald"
                    onClick={onContinue}
                    disabled={changed !== false}
                >
                    Save and continue →
                </button>
            </div>
        </section>
    );
}

import React from 'react';
import { fmt } from '../../content/copy.js';
import { describeRejection, pscFollowUps } from '../../lib/cs01.js';
import { formatDateOf } from './format.js';

/**
 * What happened to the filing. The test-mode banner is checked first and the accepted
 * wording is never shown for a test-mode order.
 */
export default function FilingStatus({ order, company, directors, pscs, onRetry }) {
    const status = order?.filing_status;
    const testMode = order?.filing_mode === 'test' && status === 'submitted';
    const accepted = status === 'accepted';

    if (!order || (status !== 'submitted' && !accepted && status !== 'rejected')) {
        return null;
    }

    const registerUrl = company?.company_number
        ? `https://find-and-update.company-information.service.gov.uk/company/${company.company_number}/filing-history`
        : null;

    const followUps = accepted ? pscFollowUps(directors, pscs) : [];

    return (
        <section className="cf-card" aria-labelledby="status-title" aria-live="polite">
            <h2 className="cf-card-title" id="status-title">
                {accepted ? 'Statement accepted' : status === 'rejected' ? 'Statement not accepted' : 'Statement submitted'}
            </h2>

            {testMode && (
                <div className="cf-banner cf-banner-info" role="status">
                    {fmt('testMode')}
                </div>
            )}

            {status === 'submitted' && !testMode && (
                <p className="cf-card-desc">
                    Submitted to Companies House on {formatDateOf(order.submitted_at)}. We will update this
                    page and email you when they accept it.
                </p>
            )}

            {accepted && (
                <>
                    <p className="cf-card-desc">
                        Companies House has accepted the statement. Your next confirmation date is{' '}
                        {formatDateOf(company?.confirmation_statement?.next_made_up_to)}.
                    </p>
                    {registerUrl && (
                        <p>
                            <a href={registerUrl} target="_blank" rel="noreferrer">
                                See the filing history on the public register
                            </a>
                        </p>
                    )}
                    {followUps.map(({ director, psc, certainty }) => (
                        <p key={director.name} className="cf-muted-text">
                            {certainty === 'certain'
                                ? fmt('pscFollowUp', {
                                      name: director.name,
                                      date: formatDateOf(company?.confirmation_statement?.next_made_up_to),
                                  })
                                : `${director.name} may also be listed as ${psc.name} (PSC) and may need to give their personal code separately.`}
                        </p>
                    ))}
                </>
            )}

            {status === 'rejected' && (
                <>
                    <div className="cf-banner cf-banner-error" role="alert">
                        {describeRejection(order.rejection_reason)}
                    </div>
                    <p className="cf-card-desc">{fmt('rejectedFree')}</p>
                    <div className="cf-card-actions">
                        <button type="button" className="cf-btn cf-btn-emerald" onClick={onRetry}>
                            Fix and resubmit
                        </button>
                    </div>
                </>
            )}
        </section>
    );
}

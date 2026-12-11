import React from 'react';
import {
    estimatedCorpTaxDates,
    formatAddress,
    formatDate,
    formatStatus,
    isDueWithinThreeMonths,
    isOverdue,
} from '../lib/format.js';

const STATUS_CHIP = {
    'Up to date': 'cf-status-green',
    'Due soon': 'cf-status-blue',
    Overdue: 'cf-status-amber',
    Submitted: 'cf-status-green',
};

function Skeleton() {
    return (
        <div className="cf-content-stack" aria-busy="true" aria-live="polite">
            <span className="cf-sr-only">Loading your company details…</span>
            <div className="cf-card cf-skeleton-card">
                <div className="cf-skeleton cf-skeleton-line-lg" />
                <div className="cf-skeleton cf-skeleton-line" />
                <div className="cf-skeleton cf-skeleton-line-sm" />
            </div>
            <div className="cf-two-col">
                <div className="cf-card cf-skeleton-card">
                    <div className="cf-skeleton cf-skeleton-line" />
                    <div className="cf-skeleton cf-skeleton-line" />
                </div>
                <div className="cf-card cf-skeleton-card">
                    <div className="cf-skeleton cf-skeleton-line" />
                    <div className="cf-skeleton cf-skeleton-line" />
                </div>
            </div>
        </div>
    );
}

/**
 * One status card with one primary action, then the facts the register holds. The
 * Corporation Tax figure is an estimate and only appears when the owner enables it.
 */
export default function Overview({
    company,
    companyNumber,
    companyName,
    directors = [],
    order,
    isFiled,
    onFile,
    onOpenAccount,
    userEmail,
    loading,
    showCorpTaxEstimate,
}) {
    if (loading && !company) return <Skeleton />;

    const confirmation = company?.confirmation_statement || {};
    const overdue = Boolean(confirmation.overdue) || isOverdue(confirmation.next_due);
    const dueSoon = isDueWithinThreeMonths(confirmation.next_due);
    const submitted = order?.filing_status === 'submitted';
    const status = submitted || isFiled ? 'Submitted' : overdue ? 'Overdue' : dueSoon ? 'Due soon' : 'Up to date';

    const accountsDue = company?.accounts?.next_due;
    const accountsOverdue = Boolean(company?.accounts?.overdue) || isOverdue(accountsDue);
    const taxDates = showCorpTaxEstimate
        ? estimatedCorpTaxDates(company?.accounts?.next_made_up_to)
        : { paymentDue: null, returnDue: null };

    return (
        <div className="cf-content-stack">
            <section className="cf-card cf-highlight-card" aria-labelledby="overview-status">
                <div className="cf-card-split">
                    <div>
                        <span className={`cf-status-chip ${STATUS_CHIP[status]}`}>{status}</span>
                        <h2 className="cf-card-title" id="overview-status">
                            {overdue ? 'Your statement is overdue' : 'Your confirmation statement'}
                        </h2>
                        <p className="cf-card-desc">
                            Confirmation date {formatDate(confirmation.next_made_up_to)}. Companies House must
                            receive the statement by <strong>{formatDate(confirmation.next_due)}</strong>.
                        </p>
                        {submitted && (
                            <p className="cf-muted-text cf-muted-text--tight">
                                Submitted — we will update this page and email you when Companies House
                                accepts it.
                            </p>
                        )}
                    </div>

                    <div className="cf-card-actions">
                        <button type="button" onClick={onFile} className="cf-btn cf-btn-emerald">
                            {isFiled || submitted ? 'View the filing' : 'File your statement'}
                        </button>
                    </div>
                </div>
            </section>

            <section className="cf-two-col">
                <div className="cf-card">
                    <div className="cf-card-header">
                        <h3 className="cf-card-title">From the public register</h3>
                        <span className="cf-muted-text cf-muted-text--tight">Live data</span>
                    </div>

                    <dl className="cf-dl">
                        <div className="cf-dl-row">
                            <dt>Company name</dt>
                            <dd>{companyName || '—'}</dd>
                        </div>
                        <div className="cf-dl-row">
                            <dt>Company number</dt>
                            <dd>{companyNumber || '—'}</dd>
                        </div>
                        <div className="cf-dl-row">
                            <dt>Company type</dt>
                            <dd>{formatStatus(company?.type || 'ltd')}</dd>
                        </div>
                        <div className="cf-dl-row">
                            <dt>Incorporated</dt>
                            <dd>{formatDate(company?.date_of_creation)}</dd>
                        </div>
                        <div className="cf-dl-row">
                            <dt>Nature of business (SIC)</dt>
                            <dd>{(company?.sic_codes || []).join(', ') || 'Not listed'}</dd>
                        </div>
                        <div className="cf-dl-row">
                            <dt>Registered office</dt>
                            <dd>{formatAddress(company?.registered_office_address)}</dd>
                        </div>
                        <div className="cf-dl-row">
                            <dt>Accounts due</dt>
                            <dd>
                                {formatDate(accountsDue)}{' '}
                                {accountsOverdue && <span className="cf-status-chip cf-status-amber">Overdue</span>}
                            </dd>
                        </div>
                        {showCorpTaxEstimate && taxDates.paymentDue && (
                            <div className="cf-dl-row">
                                <dt>Corporation Tax (estimate)</dt>
                                <dd>
                                    Payment {formatDate(taxDates.paymentDue)} · return{' '}
                                    {formatDate(taxDates.returnDue)}{' '}
                                    <span className="cf-muted-text">
                                        Estimate only; check with your accountant.
                                    </span>
                                </dd>
                            </div>
                        )}
                    </dl>
                </div>

                <div className="cf-card">
                    <div className="cf-card-header">
                        <h3 className="cf-card-title">Your account</h3>
                        <button type="button" onClick={onOpenAccount} className="cf-link-btn">
                            Open account →
                        </button>
                    </div>

                    <div className="cf-email-box">
                        <span className="cf-meta-label">Email we write to</span>
                        <p className="cf-email-val">{userEmail || 'No email address on this account'}</p>
                        <p className="cf-muted-text cf-muted-text--tight">
                            This is the address you signed in with. We never show an address we hold for
                            anyone else.
                        </p>
                    </div>

                    <div className="cf-officers-preview">
                        <span className="cf-meta-label">Directors on the register ({directors.length})</span>
                        {directors.length === 0 ? (
                            <p className="cf-muted-text">Companies House lists no current director.</p>
                        ) : (
                            <ul className="cf-officer-list">
                                {directors.map((director) => (
                                    <li key={director.name} className="cf-officer-item">
                                        <div>
                                            <strong>{director.name}</strong>
                                            <span>{director.role}</span>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>
                </div>
            </section>
        </div>
    );
}

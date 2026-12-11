import React from 'react';

/** Email changes go through Supabase, which confirms the new address by email. */
export default function Account({
    email,
    companyName,
    companyNumber,
    emailDraft,
    onEmailDraftChange,
    onEmailSubmit,
    emailBusy,
    emailMessage,
    onSignOut,
    onSignOutEverywhere,
}) {
    return (
        <div className="cf-card" style={{ maxWidth: 560 }}>
            <div className="cf-card-header">
                <div>
                    <h2 className="cf-card-title">Account</h2>
                    <p className="cf-card-desc">
                        You sign in with a one-time code sent to your email, so there is no password to
                        manage.
                    </p>
                </div>
            </div>

            {emailMessage && (
                <div
                    className={`cf-banner ${
                        emailMessage.type === 'success' ? 'cf-banner-success' : 'cf-banner-error'
                    }`}
                    role="status"
                >
                    {emailMessage.text}
                </div>
            )}

            <dl className="cf-dl" style={{ marginTop: 16 }}>
                <div className="cf-dl-row">
                    <dt>Email address</dt>
                    <dd>{email || '—'}</dd>
                </div>
                <div className="cf-dl-row">
                    <dt>Company</dt>
                    <dd>
                        {companyName} ({companyNumber})
                    </dd>
                </div>
            </dl>

            <form onSubmit={onEmailSubmit} className="cf-auth-body" style={{ marginTop: 8 }}>
                <div className="cf-field">
                    <label htmlFor="account-email">New email address</label>
                    <input
                        id="account-email"
                        type="email"
                        autoComplete="email"
                        value={emailDraft}
                        onChange={(event) => onEmailDraftChange(event.target.value)}
                        placeholder={email || 'you@company.co.uk'}
                        className="cf-input"
                    />
                </div>
                <button type="submit" disabled={emailBusy} className="cf-btn cf-btn-emerald">
                    {emailBusy ? 'Sending the link…' : 'Send confirmation link'}
                </button>
            </form>

            <div className="cf-card-actions cf-account-signout">
                <button type="button" onClick={onSignOut} className="cf-btn cf-btn-secondary">
                    Sign out
                </button>
                <button type="button" onClick={onSignOutEverywhere} className="cf-btn cf-btn-danger-soft">
                    Sign out of all devices
                </button>
            </div>
        </div>
    );
}

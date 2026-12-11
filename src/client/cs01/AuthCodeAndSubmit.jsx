import React from 'react';
import { fmt } from '../../content/copy.js';
import { AUTH_CODE_LENGTH, isValidAuthCode, normaliseAuthCode } from '../../lib/cs01.js';

/** Task 6: the company authentication code, used once, then gone. */
export default function AuthCodeAndSubmit({
    isPaid,
    authCode,
    setAuthCode,
    submitting,
    error,
    order,
    onSubmit,
}) {
    const valid = isValidAuthCode(authCode);
    const testMode = order?.filing_mode === 'test';

    return (
        <section className="cf-card" aria-labelledby="task-submit-title">
            <h2 className="cf-card-title" id="task-submit-title">
                6. Authentication code and submit
            </h2>

            {testMode && <div className="cf-banner cf-banner-info">{fmt('testMode')}</div>}

            {!isPaid && (
                <div className="cf-banner cf-banner-info" role="status">
                    Payment must be confirmed before you can submit.
                </div>
            )}

            <p className="cf-card-desc">{fmt('authCodeWhat')}</p>
            <p className="cf-muted-text">{fmt('authCodeUse')}</p>

            {error && (
                <div className="cf-banner cf-banner-error" role="alert">
                    {error}
                </div>
            )}

            <form onSubmit={onSubmit} noValidate>
                <div className="cf-field">
                    <label htmlFor="auth-code">Company authentication code</label>
                    <input
                        id="auth-code"
                        className="cf-input"
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        maxLength={AUTH_CODE_LENGTH}
                        value={authCode}
                        onChange={(event) => setAuthCode(normaliseAuthCode(event.target.value))}
                        aria-invalid={authCode.length > 0 && !valid ? true : undefined}
                        placeholder="6 characters"
                    />
                </div>

                <div className="cf-card-actions">
                    <button
                        type="submit"
                        className="cf-btn cf-btn-emerald"
                        disabled={!isPaid || !valid || submitting}
                    >
                        {submitting ? 'Submitting…' : 'Submit to Companies House'}
                    </button>
                </div>
            </form>
        </section>
    );
}

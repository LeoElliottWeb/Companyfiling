import React from 'react';
import { fmt } from '../../content/copy.js';
import { hasCorporateDirector, isValidPersonalCode, normalisePersonalCode } from '../../lib/cs01.js';

const GOV_UK_IDV = 'https://www.gov.uk/guidance/verifying-your-identity-for-companies-house';

/** Task 2: a personal code, or a statement that it has already been given. */
export default function DirectorsIdentity({ directors, draft, update, errors, onContinue }) {
    const corporate = hasCorporateDirector(directors);
    const answers = draft.directors || {};

    const setAnswer = (name, patch) => {
        update({
            directors: {
                ...answers,
                [name]: { ...(answers[name] || {}), ...patch },
            },
        });
    };

    const complete =
        !corporate &&
        directors.length > 0 &&
        directors.every((director) => {
            const answer = answers[director.name] || {};
            return (
                answer.mode === 'already' ||
                (answer.mode === 'enter' && isValidPersonalCode(answer.code))
            );
        });

    return (
        <section className="cf-card" aria-labelledby="task-identity-title">
            <h2 className="cf-card-title" id="task-identity-title">
                2. Directors’ identity verification
            </h2>

            <p className="cf-card-desc">{fmt('personalCodeWhat')}</p>
            <p className="cf-muted-text">
                <a href={GOV_UK_IDV} target="_blank" rel="noreferrer">
                    Verify your identity for Companies House (GOV.UK)
                </a>
            </p>

            {corporate && (
                <div className="cf-banner cf-banner-error" role="alert">
                    This company has a corporate director. We cannot file for companies with a
                    corporate director yet — please contact us.
                </div>
            )}

            {errors?.identity && (
                <div className="cf-banner cf-banner-error" role="alert">
                    {errors.identity}
                </div>
            )}

            {directors.map((director) => {
                const answer = answers[director.name] || {};
                // The public register can lag behind what Companies House has received, so
                // this is a hint the customer can override.
                const hint = director.identity_verification_details?.appointment_verification_start_on;
                const showCodeError =
                    answer.mode === 'enter' && answer.touched && !isValidPersonalCode(answer.code);

                return (
                    <fieldset className="cf-fieldset" key={director.name}>
                        <legend className="cf-legend">{director.name}</legend>

                        {hint && <p className="cf-muted-text">The register suggests this is already done.</p>}

                        <label className="cf-radio">
                            <input
                                type="radio"
                                name={`identity-${director.name}`}
                                checked={answer.mode === 'already'}
                                onChange={() => setAnswer(director.name, { mode: 'already', touched: true })}
                            />
                            <span>{fmt('personalCodeAlready')}</span>
                        </label>

                        <label className="cf-radio">
                            <input
                                type="radio"
                                name={`identity-${director.name}`}
                                checked={answer.mode === 'enter'}
                                onChange={() => setAnswer(director.name, { mode: 'enter', touched: true })}
                            />
                            <span>Enter personal code</span>
                        </label>

                        {answer.mode === 'enter' && (
                            <div className="cf-field">
                                <label htmlFor={`code-${director.name}`}>
                                    Personal code for {director.name}
                                </label>
                                <input
                                    id={`code-${director.name}`}
                                    className="cf-input"
                                    type="text"
                                    autoComplete="off"
                                    spellCheck={false}
                                    inputMode="text"
                                    maxLength={16}
                                    value={answer.code || ''}
                                    onChange={(event) =>
                                        setAnswer(director.name, {
                                            code: normalisePersonalCode(event.target.value),
                                            touched: true,
                                        })
                                    }
                                    aria-invalid={showCodeError || undefined}
                                    aria-describedby={showCodeError ? `code-error-${director.name}` : undefined}
                                    placeholder="11 characters"
                                />
                                {showCodeError && (
                                    <p className="cf-field-error" id={`code-error-${director.name}`}>
                                        Enter the 11-character personal code for {director.name}.
                                    </p>
                                )}
                            </div>
                        )}
                    </fieldset>
                );
            })}

            {directors.length === 0 && (
                <p className="cf-muted-text">
                    Companies House does not list a current individual director for this company.
                </p>
            )}

            <div className="cf-card-actions">
                <button
                    type="button"
                    className="cf-btn cf-btn-emerald"
                    onClick={onContinue}
                    disabled={!complete}
                >
                    Save and continue →
                </button>
            </div>
        </section>
    );
}

import React, { useEffect, useState } from 'react';
import { fmt } from '../../content/copy.js';
import { BUSINESS } from '../../content/business.js';
import { TASK_STATUS, taskStates } from '../../lib/cs01.js';
import { pickCurrentOrder } from '../../lib/orders.js';
import { getAccessToken } from '../../lib/supabaseClient.js';
import useCs01Draft from './useCs01Draft.js';
import TaskList from './TaskList.jsx';
import CheckCompanyDetails from './CheckCompanyDetails.jsx';
import DirectorsIdentity from './DirectorsIdentity.jsx';
import RegisteredEmail from './RegisteredEmail.jsx';
import Declarations from './Declarations.jsx';
import CheckAnswersAndPay from './CheckAnswersAndPay.jsx';
import AuthCodeAndSubmit from './AuthCodeAndSubmit.jsx';
import FilingStatus from './FilingStatus.jsx';
import { formatDateOf } from './format.js';

const PORTAL_API = '/api/portal';
const TASK_SEQUENCE = ['details', 'identity', 'email', 'declarations', 'pay', 'submit'];

/**
 * The filing flow after sign-in: one task at a time, in the order Companies House
 * expects, with the payment and the submit step locked until their prerequisites are
 * actually met (checked here and again on the server).
 */
export default function Cs01Flow({
    companyNumber,
    company,
    directors = [],
    pscs = [],
    orders = [],
    price,
    eligibility,
    onRefresh,
}) {
    const { draft, update, clear } = useCs01Draft(companyNumber);
    const [active, setActive] = useState('details');
    const [errors, setErrors] = useState({});
    const [authCode, setAuthCode] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [submitError, setSubmitError] = useState(null);
    const [paying, setPaying] = useState(false);
    const [paymentError, setPaymentError] = useState(null);

    const filingEnabled = BUSINESS.capabilities.filingEnabled;
    const changesSupported = BUSINESS.capabilities.changesSupported;

    const order = pickCurrentOrder(orders, company);
    const isPaid = order?.payment_status === 'paid';
    const filingStatus = order?.filing_status;
    const finished = filingStatus === 'submitted' || filingStatus === 'accepted';
    const states = taskStates({ draft, directors, isPaid, changesSupported });

    const confirmationDate = company?.confirmation_statement?.next_made_up_to;
    const dueDate = company?.confirmation_statement?.next_due;
    const overdue = Boolean(company?.confirmation_statement?.overdue);

    // Once Companies House has accepted it, the answers have done their job.
    useEffect(() => {
        if (filingStatus === 'accepted') clear();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [filingStatus]);

    const goNext = (from) => {
        const rest = TASK_SEQUENCE.slice(TASK_SEQUENCE.indexOf(from) + 1);
        setActive(rest.find((id) => states[id] !== TASK_STATUS.CANNOT_START) || 'submit');
        setErrors({});
    };

    const handlePay = async () => {
        setPaymentError(null);
        setPaying(true);
        try {
            const token = await getAccessToken();
            if (!token) throw new Error('Your session has expired. Please sign in again.');

            const res = await fetch(`${PORTAL_API}?action=checkout`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ company_number: companyNumber }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data?.error?.message || 'We could not start the payment.');
            if (!data?.url) throw new Error('We could not open the payment page. Please try again.');

            window.location.href = data.url;
        } catch (error) {
            setPaymentError(error.message || 'We could not start the payment.');
        } finally {
            setPaying(false);
        }
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        setSubmitError(null);
        setSubmitting(true);

        try {
            const token = await getAccessToken();
            if (!token) throw new Error('Your session has expired. Please sign in again.');

            const res = await fetch(`${PORTAL_API}?action=file`, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    company_number: companyNumber,
                    authentication_code: authCode,
                    draft,
                }),
            });
            const data = await res.json().catch(() => ({}));

            // The code is used once and then forgotten.
            setAuthCode('');

            if (!res.ok) {
                if (data?.errors) setErrors(data.errors);
                throw new Error(data?.error?.message || 'We could not submit the statement.');
            }

            await onRefresh?.();
        } catch (error) {
            setSubmitError(error.message || 'We could not submit the statement.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="cf-content-stack">
            {eligibility && eligibility.eligible === false && (
                <div className="cf-banner cf-banner-error" role="alert">
                    {(eligibility.reasons || []).join(' ')}
                </div>
            )}

            <section className="cf-card">
                <h2 className="cf-card-title">File your confirmation statement</h2>
                <p className="cf-card-desc">
                    {fmt('deadlineFact', {
                        madeUpTo: formatDateOf(confirmationDate),
                        due: formatDateOf(dueDate),
                    })}
                </p>

                {overdue && (
                    <div className="cf-banner cf-banner-info" role="status">
                        The deadline has passed. You can still file, and doing so as soon as possible
                        limits the risk of enforcement action.
                    </div>
                )}

                <h3 className="cf-subheading">What you’ll need</h3>
                <ul className="cf-bullet-list">
                    <li>The company authentication code (6 characters, posted to the registered office).</li>
                    <li>A personal code for every director who has not already given one.</li>
                    <li>An email address Companies House can use to reach the company.</li>
                    <li>About 5 minutes, if you have those codes to hand.</li>
                    <li>£{price ?? 75} by card.</li>
                </ul>
            </section>

            {filingStatus === 'rejected' && (
                <FilingStatus
                    order={order}
                    company={company}
                    directors={directors}
                    pscs={pscs}
                    onRetry={() => setActive('submit')}
                />
            )}

            {finished ? (
                <FilingStatus order={order} company={company} directors={directors} pscs={pscs} />
            ) : (
                <>
                    <TaskList states={states} active={active} onSelect={setActive} />

                    {active === 'details' && (
                        <CheckCompanyDetails
                            company={company}
                            directors={directors}
                            pscs={pscs}
                            draft={draft}
                            update={update}
                            errors={errors}
                            changesSupported={changesSupported}
                            onContinue={() => goNext('details')}
                        />
                    )}

                    {active === 'identity' && (
                        <DirectorsIdentity
                            directors={directors}
                            draft={draft}
                            update={update}
                            errors={errors}
                            onContinue={() => goNext('identity')}
                        />
                    )}

                    {active === 'email' && (
                        <RegisteredEmail
                            draft={draft}
                            update={update}
                            errors={errors}
                            onContinue={() => goNext('email')}
                        />
                    )}

                    {active === 'declarations' && (
                        <Declarations
                            company={company}
                            draft={draft}
                            update={update}
                            errors={errors}
                            onContinue={() => goNext('declarations')}
                        />
                    )}

                    {active === 'pay' && (
                        <CheckAnswersAndPay
                            company={company}
                            directors={directors}
                            draft={draft}
                            price={price}
                            filingEnabled={filingEnabled}
                            paying={paying}
                            paymentError={paymentError}
                            onChange={setActive}
                            onPay={handlePay}
                        />
                    )}

                    {active === 'submit' && (
                        <AuthCodeAndSubmit
                            isPaid={isPaid}
                            authCode={authCode}
                            setAuthCode={setAuthCode}
                            submitting={submitting}
                            error={submitError}
                            order={order}
                            onSubmit={handleSubmit}
                        />
                    )}
                </>
            )}
        </div>
    );
}

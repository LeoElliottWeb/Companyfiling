import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createVeriffFrame, MESSAGES } from '@veriff/incontext-sdk';
import { normaliseCompanyNumber } from './lib/companyNumber.js';
import { BUSINESS } from './content/business.js';
import { describeError } from './lib/errors.js';
import { hasPaidOrder } from './lib/orders.js';
import {
    getAccessToken,
    supabase,
    supabaseFunctionHeaders,
    supabaseUrl,
} from './lib/supabaseClient.js';
import SignIn from './client/SignIn.jsx';
import BrandLogo from './client/BrandLogo.jsx';
import PortalLayout from './client/PortalLayout.jsx';
import CompanyHeader from './client/CompanyHeader.jsx';
import Overview from './client/Overview.jsx';
import Account from './client/Account.jsx';
import Cs01Flow from './client/cs01/Cs01Flow.jsx';
import PortalFooter from './client/PortalFooter.jsx';
import './client/portal.css';

// Public register data comes through our own proxy, which holds the Companies House
// key on the server. Nothing in this file may contain a secret.
const CH_API_BASE = '/api/ch';

// The portal's data endpoint. Every action except `price` needs an access token.
const PORTAL_API = '/api/portal';

// The Veriff SDK is still called from the browser, but its UI stays hidden unless the
// owner enables it (see BUSINESS.capabilities.veriffIdv). Filing goes through
// /api/portal?action=file, which holds the Codes and calls the function server-side.
const edgeFunction = (name) => `${supabaseUrl}/functions/v1/${name}`;
const VERIFF_SESSION_URL = import.meta.env.VITE_VERIFF_SESSION_URL || edgeFunction('create-veriff-session');

// Read company_number, email, and payment return status from URL query parameters
function getUrlParams() {
    if (typeof window === 'undefined') return { companyNumber: '', email: '', paymentStatus: '' };
    const params = new URLSearchParams(window.location.search);
    const companyNumber = normaliseCompanyNumber(
        params.get('company_number') || params.get('companyNumber') || params.get('company')
    );
    const email = (params.get('email') || '').trim().toLowerCase();
    const paymentStatus = (params.get('payment') || '').trim().toLowerCase();
    return { companyNumber, email, paymentStatus };
}

/** Drop the Stripe return parameters once they have served their purpose. */
function clearPaymentQuery() {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has('payment') && !url.searchParams.has('session_id')) return;
    url.searchParams.delete('payment');
    url.searchParams.delete('session_id');
    window.history.replaceState({}, '', url.toString());
}

// Reusable Brand Logo matching companyfiling.online — moved to src/client/BrandLogo.jsx

export default function ClientApp() {
    // Responsive state
    const [isMobile, setIsMobile] = useState(() =>
        typeof window !== 'undefined' ? window.innerWidth <= 768 : false
    );

    useEffect(() => {
        const mediaQuery = window.matchMedia('(max-width: 768px)');
        const handleResize = (e) => setIsMobile(e.matches);
        setIsMobile(mediaQuery.matches);
        mediaQuery.addEventListener('change', handleResize);
        return () => mediaQuery.removeEventListener('change', handleResize);
    }, []);

    // URL parameters (locked on the sign-in screen)
    const [urlParams] = useState(() => getUrlParams());

    // Sign-in state. There is no password: a one-time code sent to the email on the
    // account is the only way in, and the access token it returns is the only thing
    // the API trusts.
    const [session, setSession] = useState(null);
    const [sessionChecked, setSessionChecked] = useState(false);

    // Navigation view: 'company' | 'directors' | 'preparation' | 'history' | 'account'
    const [view, setView] = useState('company');

    // Portal data state
    const [companyRecord, setCompanyRecord] = useState(null);
    const [chProfile, setChProfile] = useState(null);
    const [directors, setDirectors] = useState([]);
    const [pscs, setPscs] = useState([]);
    const [filingHistory, setFilingHistory] = useState([]);
    const [orders, setOrders] = useState([]);
    const [serviceFee, setServiceFee] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);

    // Public register data for the card shown before sign-in. Public data only.
    const [publicCompany, setPublicCompany] = useState(null);
    const [publicCompanyError, setPublicCompanyError] = useState(null);
    const [eligibility, setEligibility] = useState(null);

    // Derived session shape, kept in one place: who is signed in, and which company
    // they are opening. `companyNumber` comes from the URL, never from the user row.
    const companyNumber = urlParams.companyNumber;
    const clientSession = session
        ? {
              company_number: companyNumber,
              email: String(session.user?.email || '').toLowerCase(),
          }
        : null;
    const authMode = !companyNumber
        ? 'missingParams'
        : !sessionChecked
          ? 'checking'
          : clientSession
            ? 'signedIn'
            : 'signIn';

    // Veriff director identity verification state (InContext SDK + DB synced)
    const [veriffStatus, setVeriffStatus] = useState({});
    const [veriffMessage, setVeriffMessage] = useState(null);
    const veriffFrameRef = useRef(null);

    // Stripe return state. The task list and every answer live in src/client/cs01.
    const [paymentMessage, setPaymentMessage] = useState(null);
    const [paymentReturn, setPaymentReturn] = useState(() => getUrlParams().paymentStatus);

    // Account view state: the account email changes through Supabase, which emails a
    // confirmation link to both addresses, so an address can never be taken silently.
    const [emailDraft, setEmailDraft] = useState('');
    const [emailBusy, setEmailBusy] = useState(false);
    const [emailMessage, setEmailMessage] = useState(null);

    // Only the Edge Functions still called from the browser take the publishable key
    // here; every other request carries the caller's access token instead.
    const supabaseHeaders = supabaseFunctionHeaders();

    // Derived display values
    const displayCompanyName = chProfile?.company_name || companyRecord?.company_name || 'Your Company';
    const displayCompanyNumber = companyRecord?.company_number || clientSession?.company_number || '';

    // Filing workflow statuses
    const latestFiling = filingHistory[0] || null;
    const latestFilingStatus = (latestFiling?.status || '').toLowerCase();
    // Payment is proven by an order row from the server, and by nothing else.
    const isFiled = ['filed', 'completed', 'accepted'].includes(latestFilingStatus);
    const displayFee = serviceFee !== null && serviceFee !== undefined ? Number(serviceFee) : 75;

    // Clean up any open Veriff frame on unmount
    useEffect(() => {
        return () => {
            if (veriffFrameRef.current) {
                veriffFrameRef.current.close();
                veriffFrameRef.current = null;
            }
        };
    }, []);

    // ─── Session bootstrap: Supabase owns sign-in, so ask it who is here ───
    useEffect(() => {
        if (!supabase) {
            setSessionChecked(true);
            return undefined;
        }

        let active = true;
        supabase.auth.getSession().then(({ data }) => {
            if (!active) return;
            setSession(data?.session ?? null);
            setSessionChecked(true);
        });

        const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
            setSession(nextSession ?? null);
            setSessionChecked(true);
        });

        return () => {
            active = false;
            listener?.subscription?.unsubscribe();
        };
    }, []);

    // ─── The `email` in a filing link is only a pre-fill. Drop it from the address bar
    // once the sign-in screen has it, so it is not left on screen or in a shared link.
    useEffect(() => {
        if (typeof window === 'undefined') return;
        const url = new URL(window.location.href);
        if (!url.searchParams.has('email')) return;
        url.searchParams.delete('email');
        window.history.replaceState({}, '', url.toString());
    }, []);

    // ─── Before sign-in: show the company exactly as the public register does ───
    useEffect(() => {
        if (!companyNumber || clientSession) return undefined;

        let active = true;
        setPublicCompany(null);
        setPublicCompanyError(null);

        fetch(`${CH_API_BASE}/company/${encodeURIComponent(companyNumber)}`)
            .then(async (res) => {
                if (!res.ok) {
                    const body = await res.json().catch(() => ({}));
                    throw new Error(
                        body?.error?.message || "We couldn't load that company from the public register."
                    );
                }
                return res.json();
            })
            .then((data) => {
                if (active) setPublicCompany(data);
            })
            .catch((err) => {
                if (active) setPublicCompanyError(err.message);
            });

        return () => {
            active = false;
        };
    }, [companyNumber, clientSession]);

    const loadClientData = useCallback(async (number) => {
        const cleanNum = normaliseCompanyNumber(number);
        if (!cleanNum) return;

        const token = await getAccessToken();
        if (!token) return;

        setLoading(true);
        setError(null);

        try {
            const res = await fetch(
                `${PORTAL_API}?action=profile&company_number=${encodeURIComponent(cleanNum)}`,
                { headers: { Authorization: `Bearer ${token}` } }
            );
            const data = await res.json().catch(() => ({}));

            if (!res.ok) {
                const error = new Error(data?.error?.message || 'We could not load your company details.');
                error.code = data?.error?.code;
                throw error;
            }

            setChProfile(data.company || null);
            setEligibility(data.eligibility || null);
            setDirectors(
                (data.directors || []).map((officer) => ({
                    name: formatOfficerName(officer.name),
                    role: formatStatus(officer.officer_role),
                    appointed_on: officer.appointed_on || null,
                    nationality: officer.nationality || '—',
                    country_of_residence: officer.country_of_residence || '—',
                    occupation: officer.occupation || '—',
                    identity_verification_details: officer.identity_verification_details || null,
                }))
            );
            setFilingHistory(Array.isArray(data.filings) ? data.filings : []);
            setPscs(Array.isArray(data.pscs) ? data.pscs : []);
            setOrders(Array.isArray(data.orders) ? data.orders : []);
            setServiceFee(data.price?.total ?? null);
            setCompanyRecord(
                data.company
                    ? {
                          company_number: data.company.company_number,
                          company_name: data.company.company_name,
                          // The signed-in account's own address, never one we scraped.
                          email: data.user?.email || '',
                      }
                    : null
            );
            return data;
        } catch (err) {
            console.error('[Load Client Data Error]', err);
            setError(describeError(err).message);
            return null;
        } finally {
            setLoading(false);
        }
    }, []);

    // ─── After sign-in: claim the company, then load what the portal shows ───
    useEffect(() => {
        if (!session || !companyNumber) return undefined;

        let active = true;
        setError(null);

        (async () => {
            try {
                const claimRes = await fetch(`${PORTAL_API}?action=claim`, {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${session.access_token}`,
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({ company_number: companyNumber }),
                });
                const claim = await claimRes.json().catch(() => ({}));
                if (!claimRes.ok) {
                    const error = new Error(claim?.error?.message || 'We could not open your company portal.');
                    error.code = claim?.error?.code;
                    throw error;
                }
                if (!active) return;

                setEligibility(claim.eligibility || null);
                await loadClientData(companyNumber);
            } catch (err) {
                if (!active) return;
                console.error('[Portal bootstrap error]', err);
                setError(describeError(err).message);
                setLoading(false);
            }
        })();

        return () => {
            active = false;
        };
    }, [session, companyNumber, loadClientData]);

    // ─── Helpers ───
    function formatOfficerName(name) {
        if (!name) return '';
        if (name.includes(',')) {
            const [surname, ...rest] = name.split(',');
            const firstNames = rest.join(',').trim();
            const formattedSurname = surname
                .trim()
                .toLowerCase()
                .replace(/\b\w/g, (char) => char.toUpperCase());
            return `${firstNames} ${formattedSurname}`.trim();
        }
        return name;
    }

    function formatDate(dateString) {
        if (!dateString) return 'Not available';
        const date = new Date(dateString);
        if (isNaN(date.getTime())) return dateString;
        return date.toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
        });
    }

    function formatCurrency(amount) {
        if (amount === null || amount === undefined || isNaN(Number(amount))) return '—';
        return new Intl.NumberFormat('en-GB', {
            style: 'currency',
            currency: 'GBP',
        }).format(Number(amount));
    }

    function formatAddress(addr) {
        if (!addr) return 'Not available';
        return [
            addr.premises,
            addr.address_line_1,
            addr.address_line_2,
            addr.locality,
            addr.region,
            addr.postal_code,
            addr.country,
        ]
            .filter(Boolean)
            .join(', ');
    }

    function formatStatus(status) {
        if (!status) return 'Unknown';
        return status
            .replace(/-/g, ' ')
            .replace(/\b\w/g, (char) => char.toUpperCase());
    }

    // ─── Save Veriff verification status into `director_verifications` table ───
    const saveDirectorVerificationStatus = async ({ sessionId, companyNumber, directorName, status }) => {
        if (!sessionId || !companyNumber || !directorName) return;

        try {
            const res = await fetch(
                `${supabaseUrl}/rest/v1/director_verifications?on_conflict=session_id`,
                {
                    method: 'POST',
                    headers: {
                        ...supabaseHeaders,
                        Prefer: 'resolution=merge-duplicates,return=representation',
                    },
                    body: JSON.stringify({
                        session_id: sessionId,
                        company_number: companyNumber.trim().toUpperCase(),
                        director_name: directorName,
                        status,
                        updated_at: new Date().toISOString(),
                    }),
                }
            );

            if (!res.ok) {
                const errText = await res.text();
                console.warn('[Save Director Verification Warning]', res.status, errText);
            }
        } catch (err) {
            console.warn('[Save Director Verification Error]', err);
        }
    };

    // ─── Open Veriff Identity Verification Directly Inside the Website (InContext SDK) ───
    const handleStartVeriffVerification = async (director) => {
        if (!director?.name || !displayCompanyNumber) return;

        const targetEmail = companyRecord?.email || clientSession?.email || '';
        const nameParts = director.name.trim().split(/\s+/);
        const firstName = nameParts[0] || director.name;
        const lastName = nameParts.length > 1 ? nameParts.slice(1).join(' ') : director.name;

        setVeriffMessage(null);
        setVeriffStatus((prev) => ({ ...prev, [director.name]: 'loading' }));

        try {
            const res = await fetch(VERIFF_SESSION_URL, {
                method: 'POST',
                headers: supabaseHeaders,
                body: JSON.stringify({
                    company_number: displayCompanyNumber,
                    company_name: displayCompanyName,
                    director_name: director.name,
                    first_name: firstName,
                    last_name: lastName,
                    email: targetEmail,
                    callback_url: window.location.href,
                }),
            });

            if (!res.ok) {
                const errText = await res.text();
                throw new Error(`Veriff session error (${res.status}): ${errText}`);
            }

            const data = await res.json();
            const verificationUrl = data?.url || data?.verification?.url;
            const sessionId = data?.sessionId || data?.verification?.id || null;

            if (!verificationUrl) {
                throw new Error('Veriff verification URL was not returned by the server.');
            }

            if (veriffFrameRef.current) {
                veriffFrameRef.current.close();
                veriffFrameRef.current = null;
            }

            setVeriffStatus((prev) => ({ ...prev, [director.name]: 'in_progress' }));

            veriffFrameRef.current = createVeriffFrame({
                url: verificationUrl,
                onEvent: (msg) => {
                    switch (msg) {
                        case MESSAGES.STARTED:
                            setVeriffStatus((prev) => ({ ...prev, [director.name]: 'in_progress' }));
                            break;
                        case MESSAGES.SUBMITTED:
                        case MESSAGES.FINISHED:
                            setVeriffStatus((prev) => ({ ...prev, [director.name]: 'submitted' }));
                            setVeriffMessage({
                                type: 'success',
                                text: `Identity verification submitted for ${director.name} via Veriff. Status saved and awaiting final Veriff approval.`,
                            });
                            saveDirectorVerificationStatus({
                                sessionId,
                                companyNumber: displayCompanyNumber,
                                directorName: director.name,
                                status: 'submitted',
                            });
                            if (veriffFrameRef.current) {
                                veriffFrameRef.current.close();
                                veriffFrameRef.current = null;
                            }
                            break;
                        case MESSAGES.CANCELED:
                            setVeriffStatus((prev) => ({ ...prev, [director.name]: 'idle' }));
                            if (veriffFrameRef.current) {
                                veriffFrameRef.current.close();
                                veriffFrameRef.current = null;
                            }
                            break;
                        default:
                            break;
                    }
                },
            });
        } catch (err) {
            console.error('[Veriff Verification Error]', err);
            setVeriffStatus((prev) => ({ ...prev, [director.name]: 'idle' }));
            setVeriffMessage({
                type: 'error',
                text: err.message || 'Could not start Veriff verification. Please try again.',
            });
        }
    };

    // ─── 1. Change the account email ───
    // Supabase emails a confirmation link to both the old and the new address, so an
    // address can never be swapped silently.
    const handleChangeAccountEmail = async (e) => {
        e.preventDefault();
        const next = emailDraft.trim().toLowerCase();
        setEmailMessage(null);

        if (!next || !next.includes('@')) {
            setEmailMessage({ type: 'error', text: 'Enter a valid email address.' });
            return;
        }
        if (next === clientSession?.email) {
            setEmailMessage({ type: 'error', text: 'That is already your email address.' });
            return;
        }
        if (!supabase) {
            setEmailMessage({
                type: 'error',
                text: 'Account changes are not available on this build. Please contact us.',
            });
            return;
        }

        setEmailBusy(true);
        try {
            const { error: updateError } = await supabase.auth.updateUser({ email: next });
            if (updateError) throw updateError;
            setEmailMessage({
                type: 'success',
                text: `We've sent a confirmation link to ${next}. Your current address keeps working until you confirm it.`,
            });
            setEmailDraft('');
        } catch (err) {
            console.error('[Account email change error]', err);
            setEmailMessage({
                type: 'error',
                text: 'We could not start that change. Please try again, or contact us.',
            });
        } finally {
            setEmailBusy(false);
        }
    };

    // ─── 2. Sign out of this device, or of every device ───
    const handleLogout = async () => {
        await supabase?.auth.signOut();
        setSession(null);
        setCompanyRecord(null);
        setChProfile(null);
        setDirectors([]);
        setFilingHistory([]);
        setServiceFee(null);
        setError(null);
        setEmailMessage(null);
        setEmailDraft('');
    };

    const handleSignOutEverywhere = async () => {
        await supabase?.auth.signOut({ scope: 'global' });
        setSession(null);
        setCompanyRecord(null);
        setChProfile(null);
        setDirectors([]);
        setFilingHistory([]);
        setServiceFee(null);
        setError(null);
        setEmailMessage(null);
        setEmailDraft('');
    };

    // ─── Returning from Stripe ───
    // The query string is only a hint that a checkout was attempted. We poll the order
    // until the webhook has marked it paid, so editing the address bar cannot unlock
    // the filing and a slow webhook does not look like a failed payment.
    // Declared after loadClientData: it lists that callback in its dependencies.
    useEffect(() => {
        if (paymentReturn === 'cancelled') {
            setPaymentMessage({ type: 'info', text: 'Payment cancelled. Nothing was charged.' });
            return undefined;
        }
        if (paymentReturn !== 'success' || !session || !companyNumber) return undefined;

        let cancelled = false;

        const confirmPayment = async () => {
            setPaymentMessage({
                type: 'info',
                text: 'Confirming your payment… This usually takes a few seconds.',
            });

            // About two and a half minutes of checking: fast at first, then slower.
            const schedule = [...Array(15).fill(2000), ...Array(9).fill(10_000)];

            for (let attempt = 0; attempt < schedule.length; attempt += 1) {
                if (cancelled) return;

                const profile = await loadClientData(companyNumber);
                if (cancelled) return;

                if (hasPaidOrder(profile)) {
                    setPaymentMessage({
                        type: 'success',
                        text: 'Payment confirmed. Thank you — your filing is ready to submit.',
                    });
                    setPaymentReturn('');
                    clearPaymentQuery();
                    return;
                }

                await new Promise((resolve) => setTimeout(resolve, schedule[attempt]));
            }

            if (cancelled) return;
            setPaymentMessage({
                type: 'info',
                text: "We haven't received confirmation from Stripe yet. This page will update automatically; you won't be charged twice.",
            });

            // Keep checking quietly, so the promise above stays true.
            for (let attempt = 0; attempt < 30 && !cancelled; attempt += 1) {
                await new Promise((resolve) => setTimeout(resolve, 20_000));
                if (cancelled) return;

                const profile = await loadClientData(companyNumber);
                if (cancelled) return;

                if (hasPaidOrder(profile)) {
                    setPaymentMessage({
                        type: 'success',
                        text: 'Payment confirmed. Thank you — your filing is ready to submit.',
                    });
                    setPaymentReturn('');
                    clearPaymentQuery();
                    return;
                }
            }
        };

        confirmPayment();

        return () => {
            cancelled = true;
        };
    }, [paymentReturn, session, companyNumber, loadClientData]);

    // =========================================================================
    // AUTHENTICATION GATE UI (MATCHES CLEAN LIGHT SAAS DESIGN)
    // =========================================================================
    if (!clientSession) {
        return (
            <div className="cf-portal-root">
                <header className="cf-navbar">
                    <div className="cf-nav-inner">
                        <BrandLogo />
                        <a href="/info" className="cf-btn cf-btn-secondary">
                            ← Back to Overview
                        </a>
                    </div>
                </header>

                <main className="cf-auth-wrapper">
                    <div className="cf-auth-card">
                        <div className="cf-pill-badge">
                            <span className="cf-pill-dot" />
                            Secure UK Client Filing Portal
                        </div>

                        {authMode === 'checking' && (
                            <div className="cf-auth-body">
                                <h1 className="cf-auth-title">Verifying Your Portal Link…</h1>
                                <p className="cf-auth-subtitle">
                                    Checking company credentials for <strong>{urlParams.companyNumber}</strong>.
                                </p>
                            </div>
                        )}

                        {authMode === 'missingParams' && (
                            <div className="cf-auth-body">
                                <h1 className="cf-auth-title">Company Details Required</h1>
                                <p className="cf-auth-subtitle">
                                    Please enter your UK company number and email address on the info page to launch your client portal.
                                </p>
                                <a href="/info#get-started" className="cf-btn cf-btn-emerald cf-btn-full" style={{ marginTop: 20 }}>
                                    Go to Company Lookup →
                                </a>
                            </div>
                        )}

                        {authMode === 'signIn' && (
                            <>
                                {publicCompany && (
                                    <div className="cf-auth-body" style={{ paddingBottom: 0 }}>
                                        <h2 className="cf-auth-title" style={{ fontSize: 22 }}>
                                            {publicCompany.company_name}
                                        </h2>
                                        <p className="cf-auth-subtitle">
                                            Company number {publicCompany.company_number} ·{' '}
                                            {formatStatus(publicCompany.company_status || 'unknown')}
                                        </p>

                                        <dl className="cf-dl">
                                            <div className="cf-dl-row">
                                                <dt>Registered office</dt>
                                                <dd>
                                                    {formatAddress(publicCompany.registered_office_address)}
                                                </dd>
                                            </div>
                                            <div className="cf-dl-row">
                                                <dt>Next confirmation date</dt>
                                                <dd>
                                                    {formatDate(
                                                        publicCompany.confirmation_statement?.next_made_up_to
                                                    )}
                                                </dd>
                                            </div>
                                            <div className="cf-dl-row">
                                                <dt>Deadline</dt>
                                                <dd>
                                                    {formatDate(publicCompany.confirmation_statement?.next_due)}
                                                </dd>
                                            </div>
                                        </dl>

                                        <p className="cf-muted-text" style={{ fontSize: 12 }}>
                                            From the public Companies House register.
                                        </p>
                                    </div>
                                )}

                                {publicCompanyError && (
                                    <div className="cf-auth-body" style={{ paddingBottom: 0 }}>
                                        <div className="cf-banner cf-banner-error" role="alert">
                                            {publicCompanyError}
                                        </div>
                                        <p className="cf-auth-subtitle">
                                            You can still sign in. We will look the company up again.
                                        </p>
                                    </div>
                                )}

                                <SignIn
                                    initialEmail={urlParams.email}
                                    companyNumber={companyNumber}
                                    onSignedIn={(nextSession) => setSession(nextSession)}
                                />
                            </>
                        )}

                    </div>
                </main>
                <PortalFooter />
            </div>
        );
    }

    // =========================================================================
    // AUTHENTICATED CLIENT PORTAL UI
    // =========================================================================
    return (
        <div className="cf-portal-root">
            <PortalLayout
                view={view}
                onNavigate={setView}
                onSignOut={handleLogout}
                isMobile={isMobile}
            >
                {/* Company header */}
                <CompanyHeader
                    company={chProfile}
                    companyNumber={displayCompanyNumber}
                    companyName={displayCompanyName}
                    isFiled={isFiled}
                    price={displayFee}
                    onFile={() => setView('preparation')}
                />

                {/* Global Alerts */}
                {error && <div className="cf-banner cf-banner-error">{error}</div>}
                {eligibility && eligibility.eligible === false && (
                    <div className="cf-banner cf-banner-error" role="alert">
                        {(eligibility.reasons || []).join(' ')}
                    </div>
                )}
                {paymentMessage && (
                    <div
                        className={`cf-banner ${
                            paymentMessage.type === 'success'
                                ? 'cf-banner-success'
                                : paymentMessage.type === 'info'
                                  ? 'cf-banner-info'
                                  : 'cf-banner-error'
                        }`}
                        role="status"
                        aria-live="polite"
                    >
                        {paymentMessage.text}
                    </div>
                )}
                {veriffMessage && (
                    <div className={`cf-banner ${veriffMessage.type === 'success' ? 'cf-banner-success' : 'cf-banner-error'}`}>
                        {veriffMessage.text}
                    </div>
                )}

                {/* ============================================================= */}
                {/* VIEW 1: COMPANY OVERVIEW                                      */}
                {/* ============================================================= */}
                {view === 'company' && (
                    <Overview
                        company={chProfile}
                        companyNumber={displayCompanyNumber}
                        companyName={displayCompanyName}
                        directors={directors}
                        order={orders[0] || null}
                        isFiled={isFiled}
                        loading={loading}
                        userEmail={clientSession?.email}
                        showCorpTaxEstimate={BUSINESS.capabilities.showCorpTaxEstimate}
                        onFile={() => setView('preparation')}
                        onOpenAccount={() => setView('account')}
                    />
                )}

                {/* ============================================================= */}
                {/* VIEW 2: CS01 PREPARATION & 4-STEP FILING WORKFLOW             */}
                {/* ============================================================= */}
                {/* ============================================================= */}
                {/* VIEW 2: CS01 FILING FLOW (task list, checks, pay, submit)     */}
                {/* ============================================================= */}
                {view === 'preparation' && (
                    <Cs01Flow
                        companyNumber={displayCompanyNumber}
                        company={chProfile}
                        directors={directors}
                        pscs={pscs}
                        orders={orders}
                        price={displayFee}
                        eligibility={eligibility}
                        onRefresh={() => loadClientData(displayCompanyNumber)}
                    />
                )}

                {/* ============================================================= */}
                {/* VIEW 3: DIRECTORS & VERIFF VERIFICATION                       */}
                {/* ============================================================= */}
                {view === 'directors' && (
                    <div className="cf-card">
                        <div className="cf-card-header">
                            <div>
                                <h2 className="cf-card-title">Active Company Directors</h2>
                                <p className="cf-card-desc">
                                    Directors listed on the Companies House register for {displayCompanyName}.
                                </p>
                            </div>
                        </div>

                        {directors.length === 0 ? (
                            <p className="cf-muted-text" style={{ marginTop: 16 }}>
                                No active directors found on Companies House.
                            </p>
                        ) : (
                            <div className="cf-table-wrap">
                                <table className="cf-table">
                                    <thead>
                                        <tr>
                                            <th>Director Name</th>
                                            <th>Role</th>
                                            <th>Appointed</th>
                                            <th>Nationality</th>
                                            <th>Verification Status</th>
                                            <th>Action</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {directors.map((dir) => {
                                            const st = veriffStatus[dir.name] || 'idle';
                                            return (
                                                <tr key={dir.name}>
                                                    <td><strong>{dir.name}</strong></td>
                                                    <td>{dir.role}</td>
                                                    <td>{formatDate(dir.appointed_on)}</td>
                                                    <td>{dir.nationality}</td>
                                                    <td>
                                                        <span
                                                            className={`cf-status-chip ${st === 'verified'
                                                                    ? 'cf-status-green'
                                                                    : st === 'submitted'
                                                                        ? 'cf-status-blue'
                                                                        : 'cf-status-neutral'
                                                                }`}
                                                        >
                                                            {st === 'verified'
                                                                ? '✓ Verified'
                                                                : st === 'submitted'
                                                                    ? 'Submitted'
                                                                    : 'Not Verified'}
                                                        </span>
                                                    </td>
                                                    <td>
                                                        {st === 'verified' ? (
                                                            <span className="cf-muted-text">Completed</span>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleStartVeriffVerification(dir)}
                                                                disabled={st === 'loading' || st === 'in_progress'}
                                                                className="cf-btn cf-btn-blue-soft"
                                                            >
                                                                {st === 'loading' ? 'Starting…' : 'Verify with Veriff'}
                                                            </button>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}

                {/* ============================================================= */}
                {/* VIEW 4: FILING HISTORY                                        */}
                {/* ============================================================= */}
                {view === 'history' && (
                    <div className="cf-card">
                        <div className="cf-card-header">
                            <div>
                                <h2 className="cf-card-title">Confirmation Statement Filing History</h2>
                                <p className="cf-card-desc">
                                    Past and current CS01 submissions recorded for {displayCompanyNumber}.
                                </p>
                            </div>
                        </div>

                        {filingHistory.length === 0 ? (
                            <p className="cf-muted-text" style={{ marginTop: 16 }}>
                                No confirmation statement filings recorded yet for this company.
                            </p>
                        ) : (
                            <div className="cf-table-wrap">
                                <table className="cf-table">
                                    <thead>
                                        <tr>
                                            <th>Statement Date</th>
                                            <th>Submitted On</th>
                                            <th>Reference</th>
                                            <th>Fee Paid</th>
                                            <th>Status</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filingHistory.map((item, idx) => {
                                            const st = (item.status || '').toLowerCase();
                                            const isSuccess = ['filed', 'completed', 'accepted', 'approved'].includes(st);
                                            return (
                                                <tr key={item.id || idx}>
                                                    <td><strong>{formatDate(item.statement_date || item.made_up_to)}</strong></td>
                                                    <td>{formatDate(item.created_at)}</td>
                                                    <td>{item.filing_reference || item.transaction_id || '—'}</td>
                                                    <td>{formatCurrency(item.amount_paid)}</td>
                                                    <td>
                                                        <span className={`cf-status-chip ${isSuccess ? 'cf-status-green' : 'cf-status-blue'}`}>
                                                            {formatStatus(item.status || 'Recorded')}
                                                        </span>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}

                {/* ============================================================= */}
                {/* VIEW 5: ACCOUNT                                                */}
                {/* ============================================================= */}
                {view === 'account' && (
                    <Account
                        email={clientSession?.email}
                        companyName={displayCompanyName}
                        companyNumber={displayCompanyNumber}
                        emailDraft={emailDraft}
                        onEmailDraftChange={setEmailDraft}
                        onEmailSubmit={handleChangeAccountEmail}
                        emailBusy={emailBusy}
                        emailMessage={emailMessage}
                        onSignOut={handleLogout}
                        onSignOutEverywhere={handleSignOutEverywhere}
                    />
                )}
            </PortalLayout>
        </div>
    );
}


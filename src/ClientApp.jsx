import React, { useState, useEffect, useRef } from 'react';
import { createVeriffFrame, MESSAGES } from '@veriff/incontext-sdk';

// Use the key directly or fallback to env variable if you set one up later
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_oGXmxWNXvypN8XyjM71sBA_b_DINXJo';
const SUPABASE_URL = 'https://xptlootjhzsunvsqqkro.supabase.co';

// Uses the Vite proxy locally and your host rewrite (/api/ch) on the live site
const CH_API_BASE = import.meta.env.VITE_CH_PROXY_URL || '/api/ch';
const CH_API_KEY = import.meta.env.VITE_CH_API_KEY || 'ca7f120b-6b10-43db-8043-d8602205fd58';

// Edge function endpoints
const EMAIL_NOTIFY_URL =
    import.meta.env.VITE_EMAIL_NOTIFY_URL || `${SUPABASE_URL}/functions/v1/send-password-notification`;
const VERIFF_SESSION_URL =
    import.meta.env.VITE_VERIFF_SESSION_URL || `${SUPABASE_URL}/functions/v1/create-veriff-session`;
const STRIPE_CHECKOUT_URL =
    import.meta.env.VITE_STRIPE_CHECKOUT_URL || `${SUPABASE_URL}/functions/v1/create-stripe-checkout`;
const FILE_CS01_URL =
    import.meta.env.VITE_FILE_CS01_URL || `${SUPABASE_URL}/functions/v1/file-confirmation-statement`;

const CLIENT_STORAGE_KEY = 'noirsoft_client_session';

// Hash password using Web Crypto API (SHA-256)
async function hashPassword(password) {
    const encoder = new TextEncoder();
    const data = encoder.encode(password);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Read company_number, email, and payment return status from URL query parameters
function getUrlParams() {
    if (typeof window === 'undefined') return { companyNumber: '', email: '', paymentStatus: '' };
    const params = new URLSearchParams(window.location.search);
    const companyNumber = (
        params.get('company_number') ||
        params.get('companyNumber') ||
        params.get('company') ||
        ''
    )
        .trim()
        .toUpperCase();
    const email = (params.get('email') || '').trim().toLowerCase();
    const paymentStatus = (params.get('payment') || '').trim().toLowerCase();
    return { companyNumber, email, paymentStatus };
}

// Normalize Veriff DB status into UI status
function mapDbVeriffStatus(dbStatus) {
    const s = String(dbStatus || '').toLowerCase();
    if (s === 'approved' || s === 'verified') return 'verified';
    if (s === 'submitted' || s === 'finished' || s === 'review') return 'submitted';
    if (s === 'declined' || s === 'resubmission_requested' || s === 'expired' || s === 'abandoned') return 'declined';
    return 'idle';
}

// Reusable Brand Logo matching companyfiling.online
function BrandLogo() {
    return (
        <a href="/info" className="cf-brand">
            <div className="cf-logo-box">
                <svg viewBox="0 0 120 92" width="100%" height="100%" role="img" aria-label="companyfiling.online logo">
                    <defs>
                        <linearGradient id="cf-doc-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor="#0284c7" />
                            <stop offset="100%" stopColor="#14b8a6" />
                        </linearGradient>
                        <linearGradient id="cf-house-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor="#1e3a8a" />
                            <stop offset="100%" stopColor="#2563eb" />
                        </linearGradient>
                    </defs>
                    <rect x="21" y="14" width="8" height="16" fill="#1d4ed8" />
                    <path d="M8 44L34 19l22 20-4.8 5.2L34 28.5 12.8 49.2z" fill="url(#cf-house-grad)" />
                    <path d="M34 32l12 11v7H34z" fill="#14b8a6" />
                    <path d="M16 40h7.5v30h10V52h13.5v22h-7.5V59.5h-1V77.5H16z" fill="url(#cf-house-grad)" />
                    <path d="M55 18h34l16 16v43.5H61v-7.5h36.5V37H86V25.5H62.5V66H55z" fill="url(#cf-doc-grad)" />
                    <path d="M89 18v16h16z" fill="#14b8a6" />
                    <path d="M45 78l31.5-28.5-6-6 18.5-3-3 18.5-6-6-30.5 29.5z" fill="#1d4ed8" />
                </svg>
            </div>
            <span className="cf-brand-text">
                companyfiling<span>.online</span>
            </span>
        </a>
    );
}

export default function ClientApp() {
    // Responsive state
    const [isMobile, setIsMobile] = useState(() =>
        typeof window !== 'undefined' ? window.innerWidth <= 768 : false
    );
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

    useEffect(() => {
        const mediaQuery = window.matchMedia('(max-width: 768px)');
        const handleResize = (e) => {
            setIsMobile(e.matches);
            if (!e.matches) setMobileMenuOpen(false);
        };
        setIsMobile(mediaQuery.matches);
        mediaQuery.addEventListener('change', handleResize);
        return () => mediaQuery.removeEventListener('change', handleResize);
    }, []);

    // URL parameters (locked on login screen)
    const [urlParams] = useState(() => getUrlParams());

    // Registered email for this company. A deep link may contain only the
    // company number (e.g. /client?company_number=01234567); in that case we
    // look the email up in Supabase before showing the auth screen.
    const [portalEmail, setPortalEmail] = useState(() => urlParams.email || '');
    // Load the company profile whenever we have a company number — even when an
    // email is already in the link — so the sign-up screen is fully pre-filled.
    const [emailLookupDone, setEmailLookupDone] = useState(() => !urlParams.companyNumber);
    const [emailLookupError, setEmailLookupError] = useState(null);

    // Everything we can pre-fill on the sign-up screen: company profile from
    // Companies House (name, status, address, officers, CS due date) plus price.
    const [onboarding, setOnboarding] = useState(null);

    // Editable email on the auth screen (pre-filled, but the customer can
    // correct it if our records hold the wrong address).
    const [authEmail, setAuthEmail] = useState(() => urlParams.email || '');

    // Client session state (persisted in localStorage)
    const [clientSession, setClientSession] = useState(() => {
        try {
            const saved = localStorage.getItem(CLIENT_STORAGE_KEY);
            if (!saved) return null;
            const parsed = JSON.parse(saved);
            const { companyNumber, email } = getUrlParams();
            // A deep link may carry only the company number, so only compare
            // the email when the link actually specifies one.
            if (companyNumber && parsed.company_number?.toUpperCase() !== companyNumber) {
                return null;
            }
            if (email && parsed.email?.toLowerCase() !== email) {
                return null;
            }
            return parsed;
        } catch {
            return null;
        }
    });

    // Auth mode: 'checking' | 'firstVisit' | 'login' | 'resetFromLogin' | 'missingParams'
    const [authMode, setAuthMode] = useState('checking');
    const [existingUser, setExistingUser] = useState(null);
    const [passwordInput, setPasswordInput] = useState('');
    const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
    const [authLoading, setAuthLoading] = useState(false);
    const [authError, setAuthError] = useState(null);
    const [authSuccess, setAuthSuccess] = useState(null);

    // Navigation view: 'company' | 'directors' | 'preparation' | 'history' | 'password'
    const [view, setView] = useState('company');

    // Portal data state
    const [companyRecord, setCompanyRecord] = useState(null);
    const [chProfile, setChProfile] = useState(null);
    const [directors, setDirectors] = useState([]);
    const [filingHistory, setFilingHistory] = useState([]);
    const [serviceFee, setServiceFee] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);

    // Veriff director identity verification state (InContext SDK + DB synced)
    const [veriffStatus, setVeriffStatus] = useState({});
    const [veriffMessage, setVeriffMessage] = useState(null);
    const veriffFrameRef = useRef(null);

    // Confirmation statement preparation & Companies House auto-filing state
    const [cs01Confirmed, setCs01Confirmed] = useState(false);
    const [cs01FilingLoading, setCs01FilingLoading] = useState(false);
    const [cs01FilingMessage, setCs01FilingMessage] = useState(null);

    // Filing approval & Stripe payment state
    const [showFilingSteps, setShowFilingSteps] = useState(false);
    const [paymentLoading, setPaymentLoading] = useState(false);
    const [paymentMessage, setPaymentMessage] = useState(() => {
        const { paymentStatus } = getUrlParams();
        if (paymentStatus === 'success') {
            return {
                type: 'success',
                text: 'Payment received! Thank you—your confirmation statement filing is now moving to the next step.',
            };
        }
        if (paymentStatus === 'cancelled') {
            return {
                type: 'error',
                text: 'Payment was cancelled. You can complete payment below whenever you are ready.',
            };
        }
        return null;
    });
    const [paymentCompleted, setPaymentCompleted] = useState(() => getUrlParams().paymentStatus === 'success');
    const transactionRecordedRef = useRef(false);

    // In-portal email update state
    const [isEditingEmail, setIsEditingEmail] = useState(false);
    const [emailInput, setEmailInput] = useState('');
    const [emailSaving, setEmailSaving] = useState(false);
    const [emailMessage, setEmailMessage] = useState(null);

    // In-portal change password state
    const [currentPwd, setCurrentPwd] = useState('');
    const [newPwd, setNewPwd] = useState('');
    const [confirmNewPwd, setConfirmNewPwd] = useState('');
    const [pwdSaving, setPwdSaving] = useState(false);
    const [pwdMessage, setPwdMessage] = useState(null);

    const supabaseHeaders = {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
    };

    // Derived display values
    const displayCompanyName = chProfile?.company_name || companyRecord?.company_name || 'Your Company';
    const displayCompanyNumber = companyRecord?.company_number || clientSession?.company_number || '';

    // Confirmation statement dates
    const nextStatementDue =
        chProfile?.confirmation_statement?.next_due || companyRecord?.next_confirmation_statement || null;
    const nextStatementMadeUpTo =
        chProfile?.confirmation_statement?.next_made_up_to || nextStatementDue || null;
    const dueSoon =
        Boolean(chProfile?.confirmation_statement?.overdue) || isDueWithinThreeMonths(nextStatementDue);
    const overdue =
        Boolean(chProfile?.confirmation_statement?.overdue) || isOverdue(nextStatementDue);

    // Annual accounts dates (from Companies House)
    const nextAccountsDue = chProfile?.accounts?.next_due || null;
    const nextAccountsMadeUpTo = chProfile?.accounts?.next_made_up_to || null;
    const lastAccountsMadeUpTo = chProfile?.accounts?.last_accounts?.made_up_to || null;
    const accountsDueSoon =
        Boolean(chProfile?.accounts?.overdue) || isDueWithinThreeMonths(nextAccountsDue);
    const accountsOverdue =
        Boolean(chProfile?.accounts?.overdue) || isOverdue(nextAccountsDue);

    // Estimated Corporation Tax dates (calculated from accounting period end date)
    const { paymentDue: estCorpTaxPaymentDue, returnDue: estCorpTaxReturnDue } =
        getEstimatedCorpTaxDates(nextAccountsMadeUpTo);
    const corpTaxDueSoon = isDueWithinThreeMonths(estCorpTaxPaymentDue);
    const corpTaxOverdue = isOverdue(estCorpTaxPaymentDue);

    // Filing workflow statuses
    const latestFiling = filingHistory[0] || null;
    const latestFilingStatus = (latestFiling?.status || '').toLowerCase();
    const alreadyApproved = filingHistory.some(
        (item) => (item.status || '').toLowerCase() === 'approved'
    );
    const isPaid = paymentCompleted || Boolean(latestFiling?.amount_paid && Number(latestFiling.amount_paid) > 0);
    const isFiled = ['filed', 'completed', 'accepted'].includes(latestFilingStatus);
    const anyVeriffVerified = Object.values(veriffStatus).some((s) => s === 'verified');
    const anyVeriffSubmitted = Object.values(veriffStatus).some((s) => s === 'submitted');
    const displayFee = serviceFee !== null && serviceFee !== undefined ? Number(serviceFee) : 75;
    const stepsVisible = showFilingSteps || alreadyApproved || isPaid || isFiled;

    // ─── Marketing funnel / onboarding derived values (auth screen) ───
    const funnelCompanyName = onboarding?.companyName || 'Your company';
    const funnelCompanyNumber = onboarding?.companyNumber || urlParams.companyNumber;
    const funnelCompanyStatus = (onboarding?.companyStatus || '').toLowerCase();
    const funnelDueDate = onboarding?.nextStatementDue || null;
    const funnelOverdue = Boolean(onboarding?.statementOverdue) || isOverdue(funnelDueDate);
    const funnelDueSoon = funnelOverdue || isDueWithinThreeMonths(funnelDueDate);
    const funnelFee = Number.isFinite(displayFee) && displayFee > 0 ? displayFee : 75;
    const funnelStatutoryFee = Math.min(50, funnelFee);
    const funnelServiceFee = Math.max(0, funnelFee - funnelStatutoryFee);
    const funnelOfficerNames = (onboarding?.officers || []).map((officer) => officer.name);
    const funnelAddress = formatAddress(onboarding?.address);
    const funnelDaysUntilDue = (() => {
        if (!funnelDueDate) return null;
        const due = new Date(funnelDueDate);
        if (isNaN(due.getTime())) return null;
        const today = new Date();
        due.setHours(0, 0, 0, 0);
        today.setHours(0, 0, 0, 0);
        return Math.round((due.getTime() - today.getTime()) / 86400000);
    })();

    // Clean up any open Veriff frame on unmount
    useEffect(() => {
        return () => {
            if (veriffFrameRef.current) {
                veriffFrameRef.current.close();
                veriffFrameRef.current = null;
            }
        };
    }, []);

    // ─── Record payment into `transactions` table when returning from Stripe ───
    useEffect(() => {
        if (!clientSession?.company_number) return;
        if (urlParams.paymentStatus !== 'success') return;
        if (transactionRecordedRef.current) return;

        transactionRecordedRef.current = true;

        const recordTransaction = async () => {
            try {
                const [chargeRes, costRes] = await Promise.all([
                    fetch(
                        `${SUPABASE_URL}/rest/v1/charges?description=ilike.*confirmation*statement*&select=fee&limit=1`,
                        { method: 'GET', headers: supabaseHeaders }
                    ),
                    fetch(
                        `${SUPABASE_URL}/rest/v1/cost?description=ilike.*confirmation*statement*&select=charge&limit=1`,
                        { method: 'GET', headers: supabaseHeaders }
                    ),
                ]);

                let totalCharged = 75;
                if (chargeRes.ok) {
                    const chargeData = await chargeRes.json();
                    if (Array.isArray(chargeData) && chargeData.length > 0 && chargeData[0].fee !== null) {
                        totalCharged = Number(chargeData[0].fee);
                    }
                }

                let costValue = 0;
                if (costRes.ok) {
                    const costData = await costRes.json();
                    if (Array.isArray(costData) && costData.length > 0 && costData[0].charge !== null) {
                        costValue = Number(costData[0].charge);
                    }
                }

                const insertRes = await fetch(`${SUPABASE_URL}/rest/v1/transactions`, {
                    method: 'POST',
                    headers: { ...supabaseHeaders, Prefer: 'return=representation' },
                    body: JSON.stringify({
                        trndate: new Date().toISOString(),
                        company_number: clientSession.company_number.trim().toUpperCase(),
                        total_charged: totalCharged,
                        cost: costValue,
                    }),
                });

                if (!insertRes.ok) {
                    const errText = await insertRes.text();
                    throw new Error(`Could not record transaction (${insertRes.status}): ${errText}`);
                }

                if (typeof window !== 'undefined') {
                    const cleanUrl = new URL(window.location.href);
                    cleanUrl.searchParams.delete('payment');
                    window.history.replaceState({}, '', cleanUrl.toString());
                }
            } catch (err) {
                console.error('[Record Transaction Error]', err);
            }
        };

        recordTransaction();
    }, [clientSession?.company_number, urlParams.paymentStatus]);

    // ─── Resolve everything we can pre-fill (email, company, due date, price) ───
    useEffect(() => {
        if (emailLookupDone) return;
        if (!urlParams.companyNumber) {
            setEmailLookupDone(true);
            return;
        }

        let cancelled = false;

        const fetchJson = async (url, options) => {
            try {
                const res = await fetch(url, options);
                if (!res || !res.ok) return null;
                return await res.json();
            } catch {
                return null;
            }
        };

        const loadOnboarding = async () => {
            // Companies House numbers may be stored padded (01234567) or raw (1234567).
            const raw = urlParams.companyNumber.trim().toUpperCase();
            const variants = new Set([raw]);
            if (/^\d+$/.test(raw)) variants.add(raw.padStart(8, '0'));
            const numberFilter = `company_number=in.(${[...variants].join(',')})`;
            const chHeaders = { Authorization: 'Basic ' + btoa(`${CH_API_KEY}:`) };

            try {
                const [companies, chCompany, chOfficers, chargeRows, portalUsers] = await Promise.all([
                    fetchJson(
                        `${SUPABASE_URL}/rest/v1/companies?${numberFilter}&select=company_number,company_name,email,next_confirmation_statement&limit=5`,
                        { method: 'GET', headers: supabaseHeaders }
                    ),
                    fetchJson(`${CH_API_BASE}/company/${encodeURIComponent(raw)}`, {
                        method: 'GET',
                        headers: chHeaders,
                    }),
                    fetchJson(`${CH_API_BASE}/company/${encodeURIComponent(raw)}/officers`, {
                        method: 'GET',
                        headers: chHeaders,
                    }),
                    fetchJson(
                        `${SUPABASE_URL}/rest/v1/charges?description=ilike.*confirmation*statement*&select=description,fee&limit=1`,
                        { method: 'GET', headers: supabaseHeaders }
                    ),
                    fetchJson(
                        `${SUPABASE_URL}/rest/v1/users?${numberFilter}&select=email,password_hash&limit=5`,
                        { method: 'GET', headers: supabaseHeaders }
                    ),
                ]);

                const rows = Array.isArray(companies) ? companies : [];
                const companyRow = rows.find((row) => row && row.company_number) || null;
                const userRows = Array.isArray(portalUsers) ? portalUsers : [];
                const normalizeEmail = (value) =>
                    value && String(value).includes('@') ? String(value).trim().toLowerCase() : '';

                // If a portal account with a password already exists, its email is
                // the login identity — prefer it over the company record's email.
                const accountRow = userRows.find(
                    (row) => row && row.password_hash && normalizeEmail(row.email)
                );
                let foundEmail = accountRow
                    ? normalizeEmail(accountRow.email)
                    : rows.reduce((acc, row) => acc || normalizeEmail(row?.email), '');

                // Fall back to any existing portal user row if nothing else is on file.
                if (!foundEmail) {
                    foundEmail = userRows.reduce((acc, row) => acc || normalizeEmail(row?.email), '');
                }

                const officers = Array.isArray(chOfficers?.items)
                    ? chOfficers.items
                          .filter((officer) => officer && officer.name && !officer.resigned_on)
                          .slice(0, 6)
                          .map((officer) => ({
                              name: formatOfficerName(officer.name),
                              role: String(officer.officer_role || 'officer').replace(/-/g, ' '),
                          }))
                    : [];

                const feeRow = Array.isArray(chargeRows)
                    ? chargeRows.find((row) => row && row.fee !== null && row.fee !== undefined)
                    : null;

                // An explicitly provided email in the link always wins.
                if (urlParams.email) {
                    foundEmail = urlParams.email;
                }

                if (cancelled) return;

                setOnboarding({
                    companyName: chCompany?.company_name || companyRow?.company_name || '',
                    companyNumber: chCompany?.company_number || companyRow?.company_number || raw,
                    companyStatus: chCompany?.company_status || '',
                    incorporatedOn: chCompany?.date_of_creation || null,
                    address: chCompany?.registered_office_address || null,
                    nextStatementDue:
                        chCompany?.confirmation_statement?.next_due ||
                        companyRow?.next_confirmation_statement ||
                        null,
                    statementOverdue: Boolean(chCompany?.confirmation_statement?.overdue),
                    officers,
                });

                if (feeRow && Number(feeRow.fee) > 0) {
                    setServiceFee(Number(feeRow.fee));
                }

                if (foundEmail) {
                    setPortalEmail(foundEmail);
                    setAuthEmail(foundEmail);
                } else {
                    setEmailLookupError(
                        `No registered email found for company ${raw}. Please select your company on the overview page first.`
                    );
                }
            } catch (err) {
                console.error('[Onboarding Lookup Error]', err);
                if (!cancelled) {
                    setEmailLookupError('Could not look up the details for this company.');
                }
            } finally {
                if (!cancelled) setEmailLookupDone(true);
            }
        };

        loadOnboarding();
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [emailLookupDone, urlParams.companyNumber]);

    // ─── Check if user already has a password in `users` table ───
    useEffect(() => {
        if (clientSession) return;
        if (!urlParams.companyNumber) {
            setAuthMode('missingParams');
            return;
        }
        if (!portalEmail) {
            // Still resolving the email from the company number.
            if (!emailLookupDone) {
                setAuthMode('checking');
                return;
            }
            setAuthMode(urlParams.email ? 'missingParams' : 'emailNotFound');
            return;
        }

        const checkUserAccount = async () => {
            setAuthMode('checking');
            setAuthError(null);

            try {
                const res = await fetch(
                    `${SUPABASE_URL}/rest/v1/users?company_number=eq.${encodeURIComponent(
                        urlParams.companyNumber
                    )}&email=eq.${encodeURIComponent(portalEmail)}&select=*&limit=1`,
                    {
                        method: 'GET',
                        headers: supabaseHeaders,
                    }
                );

                if (!res.ok) {
                    throw new Error(`Unable to verify account (${res.status}).`);
                }

                const data = await res.json();
                if (Array.isArray(data) && data.length > 0 && data[0].password_hash) {
                    setExistingUser(data[0]);
                    setAuthMode('login');
                } else {
                    setExistingUser(Array.isArray(data) && data.length > 0 ? data[0] : null);
                    setAuthMode('firstVisit');
                }
            } catch (err) {
                console.error('[Check User Error]', err);
                setAuthError(err.message || 'Could not check account status.');
                setAuthMode('login');
            }
        };

        checkUserAccount();
    }, [clientSession, urlParams.companyNumber, urlParams.email, portalEmail, emailLookupDone]);

    // ─── Load client portal data once authenticated ───
    useEffect(() => {
        if (!clientSession?.company_number) return;
        loadClientData(clientSession.company_number);
    }, [clientSession?.company_number]);

    const loadClientData = async (companyNumber) => {
        if (!companyNumber) return;
        const cleanNum = companyNumber.trim().toUpperCase();
        setLoading(true);
        setError(null);

        try {
            const chHeaders = {
                Authorization: 'Basic ' + btoa(`${CH_API_KEY}:`),
            };

            const [
                compRes,
                chProfileRes,
                chOfficersRes,
                historyRes,
                chargeRes,
                veriffRes,
            ] = await Promise.all([
                fetch(
                    `${SUPABASE_URL}/rest/v1/companies?company_number=eq.${encodeURIComponent(cleanNum)}&select=*&limit=1`,
                    { method: 'GET', headers: supabaseHeaders }
                ),
                fetch(`${CH_API_BASE}/company/${encodeURIComponent(cleanNum)}`, {
                    method: 'GET',
                    headers: chHeaders,
                }).catch(() => null),
                fetch(`${CH_API_BASE}/company/${encodeURIComponent(cleanNum)}/officers`, {
                    method: 'GET',
                    headers: chHeaders,
                }).catch(() => null),
                fetch(
                    `${SUPABASE_URL}/rest/v1/confirmation_statements?company_number=eq.${encodeURIComponent(
                        cleanNum
                    )}&select=*&order=created_at.desc`,
                    { method: 'GET', headers: supabaseHeaders }
                ).catch(() => null),
                fetch(
                    `${SUPABASE_URL}/rest/v1/charges?description=ilike.*confirmation*statement*&select=fee&limit=1`,
                    { method: 'GET', headers: supabaseHeaders }
                ).catch(() => null),
                fetch(
                    `${SUPABASE_URL}/rest/v1/director_verifications?company_number=eq.${encodeURIComponent(
                        cleanNum
                    )}&select=*&order=updated_at.desc`,
                    { method: 'GET', headers: supabaseHeaders }
                ).catch(() => null),
            ]);

            if (compRes && compRes.ok) {
                const compData = await compRes.json();
                if (Array.isArray(compData) && compData.length > 0) {
                    setCompanyRecord(compData[0]);
                    setEmailInput(compData[0].email || clientSession?.email || '');
                } else {
                    setEmailInput(clientSession?.email || '');
                }
            }

            if (chProfileRes && chProfileRes.ok) {
                const profileJson = await chProfileRes.json();
                setChProfile(profileJson);
            }

            if (chOfficersRes && chOfficersRes.ok) {
                const officersJson = await chOfficersRes.json();
                const activeDirectors = (officersJson?.items || [])
                    .filter((item) => !item.resigned_on)
                    .map((item) => ({
                        name: formatOfficerName(item.name),
                        role: formatStatus(item.officer_role),
                        appointed_on: item.appointed_on || null,
                        nationality: item.nationality || '—',
                        country_of_residence: item.country_of_residence || '—',
                        occupation: item.occupation || '—',
                    }));
                setDirectors(activeDirectors);
            }

            if (historyRes && historyRes.ok) {
                const histJson = await historyRes.json();
                setFilingHistory(Array.isArray(histJson) ? histJson : []);
            }

            if (chargeRes && chargeRes.ok) {
                const chargeJson = await chargeRes.json();
                if (Array.isArray(chargeJson) && chargeJson.length > 0 && chargeJson[0].fee !== null) {
                    setServiceFee(Number(chargeJson[0].fee));
                }
            }

            if (veriffRes && veriffRes.ok) {
                const veriffJson = await veriffRes.json();
                if (Array.isArray(veriffJson)) {
                    const statusMap = {};
                    veriffJson.forEach((row) => {
                        if (row.director_name && !statusMap[row.director_name]) {
                            statusMap[row.director_name] = mapDbVeriffStatus(row.status);
                        }
                    });
                    setVeriffStatus((prev) => ({ ...prev, ...statusMap }));
                }
            }
        } catch (err) {
            console.error('[Load Client Data Error]', err);
            setError(err.message || 'Unable to load company portal details.');
        } finally {
            setLoading(false);
        }
    };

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

    function isDueWithinThreeMonths(dateString) {
        if (!dateString) return false;
        const dueDate = new Date(dateString);
        if (isNaN(dueDate.getTime())) return false;
        const today = new Date();
        const threeMonthsFromNow = new Date();
        threeMonthsFromNow.setMonth(today.getMonth() + 3);
        dueDate.setHours(0, 0, 0, 0);
        today.setHours(0, 0, 0, 0);
        threeMonthsFromNow.setHours(0, 0, 0, 0);
        return dueDate <= threeMonthsFromNow;
    }

    function isOverdue(dateString) {
        if (!dateString) return false;
        const dueDate = new Date(dateString);
        if (isNaN(dueDate.getTime())) return false;
        const today = new Date();
        dueDate.setHours(0, 0, 0, 0);
        today.setHours(0, 0, 0, 0);
        return dueDate < today;
    }

    function getEstimatedCorpTaxDates(madeUpToDate) {
        if (!madeUpToDate || typeof madeUpToDate !== 'string') {
            return { paymentDue: null, returnDue: null };
        }
        const parts = madeUpToDate.split('-').map(Number);
        if (parts.length !== 3 || parts.some(isNaN)) {
            return { paymentDue: null, returnDue: null };
        }

        const [year, month, day] = parts;
        const lastDayOfOrigMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

        let paymentDate;
        let returnDate;

        if (day === lastDayOfOrigMonth) {
            paymentDate = new Date(Date.UTC(year, month + 9, 1));
            returnDate = new Date(Date.UTC(year + 1, month, 0));
        } else {
            paymentDate = new Date(Date.UTC(year, month - 1 + 9, day + 1));
            returnDate = new Date(Date.UTC(year + 1, month - 1, day));
        }

        return {
            paymentDue: paymentDate.toISOString().split('T')[0],
            returnDue: returnDate.toISOString().split('T')[0],
        };
    }

    function formatStatus(status) {
        if (!status) return 'Unknown';
        return status
            .replace(/-/g, ' ')
            .replace(/\b\w/g, (char) => char.toUpperCase());
    }

    // ─── Send Email Notification (used when changing password from Login page) ───
    const sendPasswordChangeEmail = async (email, companyNumber) => {
        try {
            const res = await fetch(EMAIL_NOTIFY_URL, {
                method: 'POST',
                headers: {
                    apikey: SUPABASE_ANON_KEY,
                    Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    email,
                    company_number: companyNumber,
                    subject: 'Your Client Portal Password Was Changed',
                    message: `Your password for company ${companyNumber} on companyfiling.online was updated. If you did not make this change, please contact Sales@NoirSoft.net immediately.`,
                }),
            });
            return res.ok;
        } catch (err) {
            console.warn('[Email Notification Warning]', err);
            return false;
        }
    };

    // ─── Save Veriff verification status into `director_verifications` table ───
    const saveDirectorVerificationStatus = async ({ sessionId, companyNumber, directorName, status }) => {
        if (!sessionId || !companyNumber || !directorName) return;

        try {
            const res = await fetch(
                `${SUPABASE_URL}/rest/v1/director_verifications?on_conflict=session_id`,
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

    // ─── Step 3 & 4: Approve CS01 Preparation & Automatically File with Companies House ───
    const handleFileConfirmationStatement = async (e) => {
        e.preventDefault();
        if (!displayCompanyNumber) return;

        setCs01FilingMessage(null);

        if (!cs01Confirmed) {
            setCs01FilingMessage({
                type: 'error',
                text: 'Please tick the confirmation box to approve the details before filing.',
            });
            return;
        }

        setCs01FilingLoading(true);

        try {
            const statementDate =
                chProfile?.confirmation_statement?.next_made_up_to ||
                nextStatementDue ||
                new Date().toISOString().split('T')[0];

            const res = await fetch(FILE_CS01_URL, {
                method: 'POST',
                headers: supabaseHeaders,
                body: JSON.stringify({
                    company_number: displayCompanyNumber,
                    company_name: displayCompanyName,
                    statement_date: statementDate,
                    email: companyRecord?.email || clientSession?.email || '',
                    registered_office_address: chProfile?.registered_office_address || null,
                    sic_codes: chProfile?.sic_codes || [],
                    directors: directors.map((d) => ({
                        name: d.name,
                        role: d.role,
                        verification_status: veriffStatus[d.name] || 'idle',
                    })),
                    amount_paid: displayFee,
                }),
            });

            const data = await res.json().catch(() => ({}));

            if (!res.ok) {
                throw new Error(data?.error || `Companies House filing failed (${res.status}).`);
            }

            setCs01FilingMessage({
                type: 'success',
                text: `Confirmation statement filed with Companies House! Reference: ${data.filing_reference || 'Recorded'}${data.mode === 'test' ? ' (Test Mode)' : ''}.`,
            });

            await loadClientData(displayCompanyNumber);
        } catch (err) {
            console.error('[CS01 Filing Error]', err);
            setCs01FilingMessage({
                type: 'error',
                text: err.message || 'Could not submit confirmation statement to Companies House.',
            });
        } finally {
            setCs01FilingLoading(false);
        }
    };

    // ─── Step 1: Process Payment with Stripe ───
    const handleStripePayment = async () => {
        if (!displayCompanyNumber) return;

        setPaymentLoading(true);
        setPaymentMessage(null);

        try {
            const feeToCharge = serviceFee !== null && serviceFee !== undefined ? Number(serviceFee) : 75;
            const currentUrl = window.location.origin + window.location.pathname;
            const queryBase = `?company_number=${encodeURIComponent(displayCompanyNumber)}&email=${encodeURIComponent(
                companyRecord?.email || clientSession?.email || ''
            )}`;

            const res = await fetch(STRIPE_CHECKOUT_URL, {
                method: 'POST',
                headers: supabaseHeaders,
                body: JSON.stringify({
                    company_number: displayCompanyNumber,
                    company_name: displayCompanyName,
                    email: companyRecord?.email || clientSession?.email || '',
                    description: 'Confirmation statement filing',
                    amount: feeToCharge,
                    currency: 'gbp',
                    success_url: `${currentUrl}${queryBase}&payment=success`,
                    cancel_url: `${currentUrl}${queryBase}&payment=cancelled`,
                }),
            });

            if (!res.ok) {
                const errText = await res.text();
                throw new Error(`Unable to start Stripe checkout (${res.status}): ${errText}`);
            }

            const data = await res.json();
            if (data?.url) {
                window.location.href = data.url;
            } else {
                throw new Error('Stripe checkout URL was not returned by the server.');
            }
        } catch (err) {
            console.error('[Stripe Checkout Error]', err);
            setPaymentMessage({
                type: 'error',
                text: err.message || 'Could not start Stripe payment. Please try again.',
            });
        } finally {
            setPaymentLoading(false);
        }
    };

    // ─── 1. First Visit: Create Password & Login ───
    const handleCreatePasswordAndLogin = async (e) => {
        e.preventDefault();
        setAuthError(null);
        setAuthSuccess(null);

        const cleanEmail = String(authEmail || '').trim().toLowerCase();
        if (!cleanEmail || !cleanEmail.includes('@')) {
            setAuthError('Please enter a valid email address.');
            return;
        }
        if (passwordInput.length < 6) {
            setAuthError('Password must be at least 6 characters long.');
            return;
        }
        if (passwordInput !== confirmPasswordInput) {
            setAuthError('Passwords do not match.');
            return;
        }

        setAuthLoading(true);
        try {
            const hashed = await hashPassword(passwordInput);
            let savedUser = null;
            let targetUser = existingUser;

            // The customer may have corrected the pre-filled email. Re-check
            // that address so we never overwrite another account's password.
            if (cleanEmail !== String(portalEmail || '').toLowerCase()) {
                const lookupRes = await fetch(
                    `${SUPABASE_URL}/rest/v1/users?company_number=eq.${encodeURIComponent(
                        urlParams.companyNumber
                    )}&email=eq.${encodeURIComponent(cleanEmail)}&select=*&limit=1`,
                    { method: 'GET', headers: supabaseHeaders }
                );
                if (!lookupRes.ok) throw new Error(`Could not verify email (${lookupRes.status}).`);
                const lookupData = await lookupRes.json();
                targetUser = Array.isArray(lookupData) && lookupData.length > 0 ? lookupData[0] : null;

                if (targetUser?.password_hash) {
                    throw new Error(
                        'An account already exists for this email address. Please sign in instead.'
                    );
                }
            }

            if (targetUser?.id) {
                const res = await fetch(`${SUPABASE_URL}/rest/v1/users?id=eq.${targetUser.id}`, {
                    method: 'PATCH',
                    headers: { ...supabaseHeaders, Prefer: 'return=representation' },
                    body: JSON.stringify({ password_hash: hashed, email: cleanEmail }),
                });
                if (!res.ok) throw new Error(`Could not save password (${res.status}).`);
                const data = await res.json();
                savedUser = Array.isArray(data) ? data[0] : targetUser;
            } else {
                const res = await fetch(`${SUPABASE_URL}/rest/v1/users`, {
                    method: 'POST',
                    headers: { ...supabaseHeaders, Prefer: 'return=representation' },
                    body: JSON.stringify({
                        company_number: urlParams.companyNumber,
                        email: cleanEmail,
                        password_hash: hashed,
                    }),
                });
                if (!res.ok) throw new Error(`Could not create portal account (${res.status}).`);
                const data = await res.json();
                savedUser = Array.isArray(data) ? data[0] : null;
            }

            const sessionPayload = {
                id: savedUser?.id || null,
                company_number: urlParams.companyNumber,
                email: cleanEmail,
            };
            localStorage.setItem(CLIENT_STORAGE_KEY, JSON.stringify(sessionPayload));
            setPortalEmail(cleanEmail);
            setClientSession(sessionPayload);
            setPasswordInput('');
            setConfirmPasswordInput('');
        } catch (err) {
            console.error('[Create Password Error]', err);
            setAuthError(err.message || 'Could not create password.');
        } finally {
            setAuthLoading(false);
        }
    };

    // ─── 2. Returning Visit: Login with Password ───
    const handleLogin = async (e) => {
        e.preventDefault();
        setAuthError(null);
        setAuthSuccess(null);

        if (!passwordInput) {
            setAuthError('Please enter your password.');
            return;
        }

        const cleanEmail = String(authEmail || '').trim().toLowerCase();
        if (!cleanEmail || !cleanEmail.includes('@')) {
            setAuthError('Please enter a valid email address.');
            return;
        }

        setAuthLoading(true);
        try {
            const hashed = await hashPassword(passwordInput);
            const res = await fetch(
                `${SUPABASE_URL}/rest/v1/users?company_number=eq.${encodeURIComponent(
                    urlParams.companyNumber
                )}&email=eq.${encodeURIComponent(cleanEmail)}&select=*&limit=1`,
                { method: 'GET', headers: supabaseHeaders }
            );

            if (!res.ok) throw new Error(`Login verification failed (${res.status}).`);
            const data = await res.json();
            const userRecord = Array.isArray(data) && data.length > 0 ? data[0] : null;

            if (!userRecord || userRecord.password_hash !== hashed) {
                throw new Error('Incorrect password. Please try again or reset your password.');
            }

            const sessionPayload = {
                id: userRecord.id,
                company_number: urlParams.companyNumber,
                email: cleanEmail,
            };
            localStorage.setItem(CLIENT_STORAGE_KEY, JSON.stringify(sessionPayload));
            setClientSession(sessionPayload);
            setPasswordInput('');
        } catch (err) {
            console.error('[Login Error]', err);
            setAuthError(err.message || 'Unable to sign in.');
        } finally {
            setAuthLoading(false);
        }
    };

    // ─── 3. Reset Password From Login Screen ───
    const handleResetPasswordFromLogin = async (e) => {
        e.preventDefault();
        setAuthError(null);
        setAuthSuccess(null);

        if (passwordInput.length < 6) {
            setAuthError('New password must be at least 6 characters long.');
            return;
        }
        if (passwordInput !== confirmPasswordInput) {
            setAuthError('Passwords do not match.');
            return;
        }

        const cleanEmail = String(authEmail || '').trim().toLowerCase();
        if (!cleanEmail || !cleanEmail.includes('@')) {
            setAuthError('Please enter a valid email address.');
            return;
        }

        setAuthLoading(true);
        try {
            const hashed = await hashPassword(passwordInput);
            const res = await fetch(
                `${SUPABASE_URL}/rest/v1/users?company_number=eq.${encodeURIComponent(
                    urlParams.companyNumber
                )}&email=eq.${encodeURIComponent(cleanEmail)}`,
                {
                    method: 'PATCH',
                    headers: { ...supabaseHeaders, Prefer: 'return=representation' },
                    body: JSON.stringify({ password_hash: hashed }),
                }
            );

            if (!res.ok) throw new Error(`Password reset failed (${res.status}).`);
            await sendPasswordChangeEmail(cleanEmail, urlParams.companyNumber);

            setPasswordInput('');
            setConfirmPasswordInput('');
            setAuthSuccess('Your password has been updated. Please sign in with your new password.');
            setAuthMode('login');
        } catch (err) {
            console.error('[Reset Password Error]', err);
            setAuthError(err.message || 'Could not reset password.');
        } finally {
            setAuthLoading(false);
        }
    };

    // ─── 4. In-Portal Email Update ───
    const handleSaveEmail = async (e) => {
        e.preventDefault();
        const trimmed = emailInput.trim().toLowerCase();
        if (!trimmed || !trimmed.includes('@')) {
            setEmailMessage({ type: 'error', text: 'Please enter a valid email address.' });
            return;
        }

        setEmailSaving(true);
        setEmailMessage(null);

        try {
            await Promise.all([
                fetch(
                    `${SUPABASE_URL}/rest/v1/companies?company_number=eq.${encodeURIComponent(displayCompanyNumber)}`,
                    {
                        method: 'PATCH',
                        headers: supabaseHeaders,
                        body: JSON.stringify({ email: trimmed }),
                    }
                ),
                fetch(
                    `${SUPABASE_URL}/rest/v1/users?company_number=eq.${encodeURIComponent(displayCompanyNumber)}`,
                    {
                        method: 'PATCH',
                        headers: supabaseHeaders,
                        body: JSON.stringify({ email: trimmed }),
                    }
                ),
            ]);

            const updatedSession = { ...clientSession, email: trimmed };
            localStorage.setItem(CLIENT_STORAGE_KEY, JSON.stringify(updatedSession));
            setClientSession(updatedSession);
            setCompanyRecord((prev) => (prev ? { ...prev, email: trimmed } : prev));
            setIsEditingEmail(false);
            setEmailMessage({ type: 'success', text: 'Notification email address updated.' });
        } catch (err) {
            console.error('[Update Email Error]', err);
            setEmailMessage({ type: 'error', text: 'Could not update email address.' });
        } finally {
            setEmailSaving(false);
        }
    };

    // ─── 5. In-Portal Password Update ───
    const handleChangePasswordInPortal = async (e) => {
        e.preventDefault();
        setPwdMessage(null);

        if (newPwd.length < 6) {
            setPwdMessage({ type: 'error', text: 'New password must be at least 6 characters.' });
            return;
        }
        if (newPwd !== confirmNewPwd) {
            setPwdMessage({ type: 'error', text: 'New passwords do not match.' });
            return;
        }

        setPwdSaving(true);
        try {
            const currentHash = await hashPassword(currentPwd);
            const verifyRes = await fetch(
                `${SUPABASE_URL}/rest/v1/users?company_number=eq.${encodeURIComponent(
                    displayCompanyNumber
                )}&email=eq.${encodeURIComponent(clientSession.email)}&select=password_hash&limit=1`,
                { method: 'GET', headers: supabaseHeaders }
            );
            const verifyData = await verifyRes.json();
            if (!Array.isArray(verifyData) || verifyData[0]?.password_hash !== currentHash) {
                throw new Error('Current password is incorrect.');
            }

            const newHash = await hashPassword(newPwd);
            const patchRes = await fetch(
                `${SUPABASE_URL}/rest/v1/users?company_number=eq.${encodeURIComponent(
                    displayCompanyNumber
                )}&email=eq.${encodeURIComponent(clientSession.email)}`,
                {
                    method: 'PATCH',
                    headers: supabaseHeaders,
                    body: JSON.stringify({ password_hash: newHash }),
                }
            );

            if (!patchRes.ok) throw new Error('Failed to update password.');

            setCurrentPwd('');
            setNewPwd('');
            setConfirmNewPwd('');
            setPwdMessage({ type: 'success', text: 'Password updated successfully.' });
        } catch (err) {
            setPwdMessage({ type: 'error', text: err.message || 'Could not update password.' });
        } finally {
            setPwdSaving(false);
        }
    };

    // ─── Logout ───
    const handleLogout = () => {
        localStorage.removeItem(CLIENT_STORAGE_KEY);
        setClientSession(null);
        setCompanyRecord(null);
        setChProfile(null);
        setDirectors([]);
        setFilingHistory([]);
        setPasswordInput('');
        setConfirmPasswordInput('');
        setAuthError(null);
        setAuthSuccess(null);
    };

    // =========================================================================
    // AUTHENTICATION GATE UI (MATCHES CLEAN LIGHT SAAS DESIGN)
    // =========================================================================
    if (!clientSession) {
        return (
            <div className="cf-portal-root">
                <PortalStyles />
                <header className="cf-navbar">
                    <div className="cf-nav-inner">
                        <BrandLogo />
                        <a href="/info" className="cf-btn cf-btn-secondary">
                            ← Back to Overview
                        </a>
                    </div>
                </header>

                <main className={`cf-auth-wrapper ${authMode === 'firstVisit' ? 'cf-auth-wrapper-wide' : ''}`}>
                    <div className={`cf-auth-card ${authMode === 'firstVisit' ? 'cf-auth-card-wide' : ''}`}>
                        <div className="cf-pill-badge">
                            <span className="cf-pill-dot" />
                            {authMode === 'firstVisit'
                                ? 'Company found on Companies House'
                                : 'Secure UK Client Filing Portal'}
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

                        {authMode === 'emailNotFound' && (
                            <div className="cf-auth-body">
                                <h1 className="cf-auth-title">No Email on File</h1>
                                <p className="cf-auth-subtitle">
                                    {emailLookupError ||
                                        `We could not find a registered email address for company ${urlParams.companyNumber}.`}
                                </p>
                                <a href="/info#get-started" className="cf-btn cf-btn-emerald cf-btn-full" style={{ marginTop: 20 }}>
                                    Go to Company Lookup →
                                </a>
                            </div>
                        )}

                        {authMode === 'firstVisit' && (
                            <div className="cf-funnel">
                                <form onSubmit={handleCreatePasswordAndLogin} className="cf-funnel-main cf-auth-body">
                                    <div className="cf-step-track" aria-label="Registration progress">
                                        <div className="cf-step done">
                                            <span className="cf-step-num">✓</span>
                                            <span className="cf-step-label">Company details<strong>Pre-filled</strong></span>
                                        </div>
                                        <div className="cf-step current">
                                            <span className="cf-step-num">2</span>
                                            <span className="cf-step-label">Secure account<strong>Set password</strong></span>
                                        </div>
                                        <div className="cf-step">
                                            <span className="cf-step-num">3</span>
                                            <span className="cf-step-label">Review &amp; file<strong>2 minutes</strong></span>
                                        </div>
                                    </div>

                                    <h1 className="cf-auth-title">Almost there — just set a password</h1>
                                    <p className="cf-auth-subtitle">
                                        We found <strong>{funnelCompanyName}</strong> on Companies House and pre-filled
                                        everything needed. Choose a password to open your account and preview your
                                        pre-filled Confirmation Statement.
                                    </p>

                                    <div className="cf-company-card">
                                        <div className="cf-company-card-head">
                                            <div>
                                                <div className="cf-company-card-name">{funnelCompanyName}</div>
                                                <div className="cf-company-card-number">
                                                    Company No. {funnelCompanyNumber}
                                                    {onboarding?.incorporatedOn
                                                        ? ` · Incorporated ${formatDate(onboarding.incorporatedOn)}`
                                                        : ''}
                                                </div>
                                            </div>
                                            {funnelCompanyStatus && (
                                                <span
                                                    className={`cf-status-pill ${
                                                        funnelCompanyStatus === 'active' ? 'is-active' : ''
                                                    }`}
                                                >
                                                    {funnelCompanyStatus.replace(/-/g, ' ')}
                                                </span>
                                            )}
                                        </div>

                                        <dl className="cf-summary-grid">
                                            {funnelDueDate && (
                                                <div>
                                                    <dt>Next confirmation statement due</dt>
                                                    <dd>
                                                        {formatDate(funnelDueDate)}
                                                        {funnelOverdue ? (
                                                            <span className="cf-due-badge is-overdue">Overdue</span>
                                                        ) : funnelDueSoon && funnelDaysUntilDue !== null ? (
                                                            <span className="cf-due-badge is-soon">
                                                                {funnelDaysUntilDue} days left
                                                            </span>
                                                        ) : null}
                                                    </dd>
                                                </div>
                                            )}
                                            {funnelOfficerNames.length > 0 && (
                                                <div>
                                                    <dt>
                                                        Director{funnelOfficerNames.length > 1 ? 's' : ''} on record
                                                    </dt>
                                                    <dd>{funnelOfficerNames.join(', ')}</dd>
                                                </div>
                                            )}
                                            {onboarding?.address && (
                                                <div className="cf-span-2">
                                                    <dt>Registered office</dt>
                                                    <dd>{funnelAddress}</dd>
                                                </div>
                                            )}
                                        </dl>
                                    </div>

                                    {authError && <div className="cf-banner cf-banner-error">{authError}</div>}

                                    <div className="cf-field">
                                        <label htmlFor="signup-email">Email for filing updates</label>
                                        <input
                                            id="signup-email"
                                            type="email"
                                            required
                                            value={authEmail}
                                            onChange={(e) => setAuthEmail(e.target.value)}
                                            placeholder="you@company.co.uk"
                                            className="cf-input"
                                        />
                                        <span className="cf-hint">
                                            Pre-filled from our records — edit it if this isn't your address.
                                        </span>
                                    </div>

                                    <div className="cf-field">
                                        <label htmlFor="new-password">Choose a password (min. 6 characters)</label>
                                        <input
                                            id="new-password"
                                            type="password"
                                            required
                                            minLength={6}
                                            value={passwordInput}
                                            onChange={(e) => setPasswordInput(e.target.value)}
                                            placeholder="••••••••"
                                            className="cf-input"
                                        />
                                    </div>

                                    <div className="cf-field">
                                        <label htmlFor="confirm-password">Confirm password</label>
                                        <input
                                            id="confirm-password"
                                            type="password"
                                            required
                                            minLength={6}
                                            value={confirmPasswordInput}
                                            onChange={(e) => setConfirmPasswordInput(e.target.value)}
                                            placeholder="••••••••"
                                            className="cf-input"
                                        />
                                    </div>

                                    <button type="submit" disabled={authLoading} className="cf-btn cf-btn-emerald cf-btn-full cf-btn-cta">
                                        {authLoading ? 'Creating your account…' : 'Create Password & Preview My CS01 →'}
                                    </button>
                                    <p className="cf-cta-note">
                                        No payment today — you review and approve your pre-filled statement first.
                                    </p>

                                    <ul className="cf-trust-list">
                                        <li>
                                            <span className="cf-check">✓</span> Takes under 2 minutes — nothing to type
                                            except your password
                                        </li>
                                        <li>
                                            <span className="cf-check">✓</span> Official Companies House filing with
                                            instant PDF receipt
                                        </li>
                                        <li>
                                            <span className="cf-check">✓</span> Automated 30, 14 &amp; 7-day deadline
                                            reminders included
                                        </li>
                                        <li>
                                            <span className="cf-check">✓</span> One-off fee, no subscription
                                        </li>
                                    </ul>

                                    <p className="cf-auth-footer-links">
                                        Already set a password?{' '}
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setAuthError(null);
                                                setAuthMode('login');
                                            }}
                                            className="cf-link-btn"
                                        >
                                            Sign in instead
                                        </button>
                                    </p>
                                </form>

                                <aside className="cf-funnel-aside">
                                    <div className="cf-order-card">
                                        <div className="cf-order-kicker">Your filing</div>
                                        <h2 className="cf-order-title">Confirmation Statement (CS01)</h2>
                                        <div className="cf-order-company">{funnelCompanyName}</div>

                                        <div className="cf-order-row">
                                            <span>Companies House statutory fee</span>
                                            <span>£{funnelStatutoryFee}</span>
                                        </div>
                                        <div className="cf-order-row">
                                            <span>Preparation, filing &amp; reminders</span>
                                            <span>£{funnelServiceFee}</span>
                                        </div>
                                        <div className="cf-order-total">
                                            <span>Total</span>
                                            <strong>£{funnelFee}</strong>
                                        </div>
                                        <div className="cf-order-note">
                                            One-off payment, only when you file. Nothing due today.
                                        </div>

                                        <div className="cf-order-divider" />

                                        <ul className="cf-order-benefits">
                                            <li>Pre-filled by us — you only check &amp; approve</li>
                                            <li>Filed directly with Companies House</li>
                                            <li>Deadline reminders so you never miss it</li>
                                        </ul>

                                        <div className="cf-guarantee">
                                            <span className="cf-guarantee-icon">🔒</span>
                                            <div>
                                                <strong>Secure &amp; transparent</strong>
                                                <span>No hidden extras. No recurring charges.</span>
                                            </div>
                                        </div>
                                    </div>
                                </aside>
                            </div>
                        )}

                        {authMode === 'login' && (
                            <form onSubmit={handleLogin} className="cf-auth-body">
                                <h1 className="cf-auth-title">Welcome back — sign in to continue</h1>
                                <p className="cf-auth-subtitle">
                                    Your Confirmation Statement for <strong>{funnelCompanyName}</strong> is pre-filled and
                                    ready to review.
                                </p>

                                <div className="cf-locked-meta">
                                    <div>
                                        <span className="cf-meta-label">Company</span>
                                        <span className="cf-meta-val">{funnelCompanyName}</span>
                                    </div>
                                    <div>
                                        <span className="cf-meta-label">Company Number</span>
                                        <span className="cf-meta-val">{funnelCompanyNumber}</span>
                                    </div>
                                </div>

                                {authError && <div className="cf-banner cf-banner-error">{authError}</div>}
                                {authSuccess && <div className="cf-banner cf-banner-success">{authSuccess}</div>}

                                <div className="cf-field">
                                    <label htmlFor="login-email">Email</label>
                                    <input
                                        id="login-email"
                                        type="email"
                                        required
                                        value={authEmail}
                                        onChange={(e) => setAuthEmail(e.target.value)}
                                        placeholder="you@company.co.uk"
                                        className="cf-input"
                                    />
                                </div>

                                <div className="cf-field">
                                    <label htmlFor="login-password">Password</label>
                                    <input
                                        id="login-password"
                                        type="password"
                                        required
                                        value={passwordInput}
                                        onChange={(e) => setPasswordInput(e.target.value)}
                                        placeholder="Enter your password"
                                        className="cf-input"
                                    />
                                </div>

                                <button type="submit" disabled={authLoading} className="cf-btn cf-btn-emerald cf-btn-full cf-btn-cta">
                                    {authLoading ? 'Signing In…' : 'Sign In & Continue My Filing →'}
                                </button>

                                <div className="cf-auth-footer-links">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setAuthError(null);
                                            setAuthSuccess(null);
                                            setPasswordInput('');
                                            setConfirmPasswordInput('');
                                            setAuthMode('resetFromLogin');
                                        }}
                                        className="cf-link-btn"
                                    >
                                        Forgot or reset password?
                                    </button>
                                </div>
                            </form>
                        )}

                        {authMode === 'resetFromLogin' && (
                            <form onSubmit={handleResetPasswordFromLogin} className="cf-auth-body">
                                <h1 className="cf-auth-title">Reset Portal Password</h1>
                                <p className="cf-auth-subtitle">
                                    Set a new password for <strong>{funnelCompanyName}</strong>. An email confirmation will be sent to the address below.
                                </p>

                                {authError && <div className="cf-banner cf-banner-error">{authError}</div>}

                                <div className="cf-field">
                                    <label htmlFor="reset-email">Email</label>
                                    <input
                                        id="reset-email"
                                        type="email"
                                        required
                                        value={authEmail}
                                        onChange={(e) => setAuthEmail(e.target.value)}
                                        placeholder="you@company.co.uk"
                                        className="cf-input"
                                    />
                                </div>

                                <div className="cf-field">
                                    <label htmlFor="reset-password">New Password</label>
                                    <input
                                        id="reset-password"
                                        type="password"
                                        required
                                        minLength={6}
                                        value={passwordInput}
                                        onChange={(e) => setPasswordInput(e.target.value)}
                                        placeholder="At least 6 characters"
                                        className="cf-input"
                                    />
                                </div>

                                <div className="cf-field">
                                    <label htmlFor="reset-confirm">Confirm New Password</label>
                                    <input
                                        id="reset-confirm"
                                        type="password"
                                        required
                                        minLength={6}
                                        value={confirmPasswordInput}
                                        onChange={(e) => setConfirmPasswordInput(e.target.value)}
                                        placeholder="Repeat new password"
                                        className="cf-input"
                                    />
                                </div>

                                <button type="submit" disabled={authLoading} className="cf-btn cf-btn-emerald cf-btn-full">
                                    {authLoading ? 'Updating Password…' : 'Update Password'}
                                </button>

                                <div className="cf-auth-footer-links">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setAuthError(null);
                                            setAuthMode('login');
                                        }}
                                        className="cf-link-btn"
                                    >
                                        ← Back to Sign In
                                    </button>
                                </div>
                            </form>
                        )}
                    </div>
                </main>
            </div>
        );
    }

    // =========================================================================
    // AUTHENTICATED CLIENT PORTAL UI
    // =========================================================================
    const navItems = [
        { id: 'company', label: 'Company Overview' },
        { id: 'preparation', label: 'File CS01 Statement' },
        { id: 'directors', label: `Directors (${directors.length})` },
        { id: 'history', label: `Filing History (${filingHistory.length})` },
        { id: 'password', label: 'Account & Security' },
    ];

    return (
        <div className="cf-portal-root">
            <PortalStyles />

            {/* Top White Navigation Bar */}
            <header className="cf-navbar">
                <div className="cf-nav-inner">
                    <BrandLogo />

                    {/* Desktop Pill Navigation */}
                    {!isMobile && (
                        <nav className="cf-nav-links" aria-label="Portal Navigation">
                            {navItems.map((item) => (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => setView(item.id)}
                                    className={`cf-nav-pill ${view === item.id ? 'active' : ''}`}
                                >
                                    {item.label}
                                </button>
                            ))}
                        </nav>
                    )}

                    {/* Right Action Buttons */}
                    <div className="cf-nav-actions">
                        {!isMobile && (
                            <button
                                type="button"
                                onClick={() => loadClientData(displayCompanyNumber)}
                                className="cf-btn cf-btn-secondary"
                                disabled={loading}
                            >
                                {loading ? 'Syncing…' : 'Refresh Data'}
                            </button>
                        )}
                        <button type="button" onClick={handleLogout} className="cf-btn cf-btn-danger-soft">
                            Logout
                        </button>

                        {isMobile && (
                            <button
                                type="button"
                                onClick={() => setMobileMenuOpen((o) => !o)}
                                className="cf-btn cf-btn-secondary"
                                aria-label="Toggle Menu"
                            >
                                {mobileMenuOpen ? '✕' : '☰'}
                            </button>
                        )}
                    </div>
                </div>

                {/* Mobile Drawer */}
                {isMobile && mobileMenuOpen && (
                    <div className="cf-mobile-drawer">
                        {navItems.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                    setView(item.id);
                                    setMobileMenuOpen(false);
                                }}
                                className={`cf-mobile-nav-item ${view === item.id ? 'active' : ''}`}
                            >
                                {item.label}
                            </button>
                        ))}
                    </div>
                )}
            </header>

            <main className="cf-main-container">
                {/* Company Header Banner */}
                <section className="cf-company-hero">
                    <div>
                        <div className="cf-pill-badge">
                            <span className="cf-pill-dot" />
                            Company No. {displayCompanyNumber} • {formatStatus(chProfile?.company_status || 'active')}
                        </div>
                        <h1 className="cf-company-title">{displayCompanyName}</h1>
                        <p className="cf-company-sub">
                            Registered Office: {formatAddress(chProfile?.registered_office_address)}
                        </p>
                    </div>

                    <div className="cf-hero-cta-group">
                        {!isFiled ? (
                            <button
                                type="button"
                                onClick={() => {
                                    setShowFilingSteps(true);
                                    setView('preparation');
                                }}
                                className="cf-btn cf-btn-emerald"
                            >
                                File Confirmation Statement (£{displayFee}) →
                            </button>
                        ) : (
                            <span className="cf-status-chip cf-status-green">✓ CS01 Filed &amp; Up to Date</span>
                        )}
                    </div>
                </section>

                {/* Global Alerts */}
                {error && <div className="cf-banner cf-banner-error">{error}</div>}
                {paymentMessage && (
                    <div className={`cf-banner ${paymentMessage.type === 'success' ? 'cf-banner-success' : 'cf-banner-error'}`}>
                        {paymentMessage.text}
                    </div>
                )}
                {veriffMessage && (
                    <div className={`cf-banner ${veriffMessage.type === 'success' ? 'cf-banner-success' : 'cf-banner-error'}`}>
                        {veriffMessage.text}
                    </div>
                )}

                {/* 3-Card Compliance KPI Row (Matches Screenshot KPI Cards) */}
                <section className="cf-kpi-grid">
                    {/* KPI 1: Confirmation Statement */}
                    <div className="cf-kpi-card">
                        <span className="cf-kpi-label">CONFIRMATION STATEMENT (CS01)</span>
                        <div className={`cf-kpi-value ${overdue ? 'text-red' : dueSoon ? 'text-blue' : 'text-emerald'}`}>
                            {formatDate(nextStatementDue)}
                        </div>
                        <p className="cf-kpi-hint">
                            Made up to {formatDate(nextStatementMadeUpTo)} •{' '}
                            {overdue ? 'Overdue' : dueSoon ? 'Due within 3 months' : 'In good standing'}
                        </p>
                    </div>

                    {/* KPI 2: Annual Accounts */}
                    <div className="cf-kpi-card">
                        <span className="cf-kpi-label">ANNUAL ACCOUNTS DUE</span>
                        <div className={`cf-kpi-value ${accountsOverdue ? 'text-red' : accountsDueSoon ? 'text-blue' : 'text-slate'}`}>
                            {formatDate(nextAccountsDue)}
                        </div>
                        <p className="cf-kpi-hint">
                            Period ending {formatDate(nextAccountsMadeUpTo)}
                            {lastAccountsMadeUpTo ? ` (Last: ${formatDate(lastAccountsMadeUpTo)})` : ''}
                        </p>
                    </div>

                    {/* KPI 3: Estimated Corporation Tax */}
                    <div className="cf-kpi-card">
                        <span className="cf-kpi-label">EST. CORPORATION TAX PAYMENT</span>
                        <div className={`cf-kpi-value ${corpTaxOverdue ? 'text-red' : corpTaxDueSoon ? 'text-blue' : 'text-slate'}`}>
                            {formatDate(estCorpTaxPaymentDue)}
                        </div>
                        <p className="cf-kpi-hint">
                            CT600 Return est. due {formatDate(estCorpTaxReturnDue)}
                        </p>
                    </div>
                </section>

                {/* ============================================================= */}
                {/* VIEW 1: COMPANY OVERVIEW                                      */}
                {/* ============================================================= */}
                {view === 'company' && (
                    <div className="cf-content-stack">
                        {/* Quick Filing Action Card */}
                        <div className="cf-card cf-highlight-card">
                            <div className="cf-card-split">
                                <div>
                                    <span className="cf-eyebrow text-blue">CS01 Filing &amp; Automated Reminders</span>
                                    <h2 className="cf-card-title">
                                        {isFiled
                                            ? 'Your Confirmation Statement is Filed'
                                            : 'Ready to Approve & File Your Confirmation Statement?'}
                                    </h2>
                                    <p className="cf-card-desc">
                                        Flat <strong>£{displayFee}</strong> fee (includes the mandatory £50 Companies House statutory fee). Review your pre-filled register details and submit online in under 2 minutes.
                                    </p>
                                </div>
                                <div className="cf-card-actions">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            setShowFilingSteps(true);
                                            setView('preparation');
                                        }}
                                        className="cf-btn cf-btn-emerald"
                                    >
                                        {isFiled ? 'View Filing Details' : 'Start CS01 Review →'}
                                    </button>
                                </div>
                            </div>
                        </div>

                        {/* Two-Column Company Details Grid */}
                        <div className="cf-two-col">
                            {/* Registered Details */}
                            <div className="cf-card">
                                <div className="cf-card-header">
                                    <h3 className="cf-card-title">Companies House Register</h3>
                                    <span className="cf-status-chip cf-status-blue">Live Sync</span>
                                </div>
                                <dl className="cf-dl">
                                    <div className="cf-dl-row">
                                        <dt>Company Name</dt>
                                        <dd>{displayCompanyName}</dd>
                                    </div>
                                    <div className="cf-dl-row">
                                        <dt>Company Number</dt>
                                        <dd>{displayCompanyNumber}</dd>
                                    </div>
                                    <div className="cf-dl-row">
                                        <dt>Company Type</dt>
                                        <dd>{formatStatus(chProfile?.type || 'ltd')}</dd>
                                    </div>
                                    <div className="cf-dl-row">
                                        <dt>Incorporated On</dt>
                                        <dd>{formatDate(chProfile?.date_of_creation)}</dd>
                                    </div>
                                    <div className="cf-dl-row">
                                        <dt>SIC Codes</dt>
                                        <dd>{(chProfile?.sic_codes || []).join(', ') || 'Not listed'}</dd>
                                    </div>
                                    <div className="cf-dl-row">
                                        <dt>Registered Office</dt>
                                        <dd>{formatAddress(chProfile?.registered_office_address)}</dd>
                                    </div>
                                </dl>
                            </div>

                            {/* Notification Email & Active Officers Summary */}
                            <div className="cf-card">
                                <div className="cf-card-header">
                                    <h3 className="cf-card-title">Reminder Alerts &amp; Officers</h3>
                                    <button
                                        type="button"
                                        onClick={() => setView('directors')}
                                        className="cf-link-btn"
                                    >
                                        Manage Directors →
                                    </button>
                                </div>

                                <div className="cf-email-box">
                                    <div className="cf-email-box-top">
                                        <span className="cf-meta-label">Deadline Alert Email</span>
                                        {!isEditingEmail && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setIsEditingEmail(true);
                                                    setEmailMessage(null);
                                                }}
                                                className="cf-link-btn"
                                            >
                                                Edit
                                            </button>
                                        )}
                                    </div>

                                    {!isEditingEmail ? (
                                        <p className="cf-email-val">
                                            {companyRecord?.email || clientSession?.email || 'No email set'}
                                        </p>
                                    ) : (
                                        <form onSubmit={handleSaveEmail} className="cf-inline-form">
                                            <input
                                                type="email"
                                                required
                                                value={emailInput}
                                                onChange={(e) => setEmailInput(e.target.value)}
                                                className="cf-input"
                                            />
                                            <button type="submit" disabled={emailSaving} className="cf-btn cf-btn-emerald">
                                                {emailSaving ? 'Saving…' : 'Save'}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setIsEditingEmail(false)}
                                                className="cf-btn cf-btn-secondary"
                                            >
                                                Cancel
                                            </button>
                                        </form>
                                    )}

                                    {emailMessage && (
                                        <p className={`cf-mini-msg ${emailMessage.type === 'success' ? 'text-emerald' : 'text-red'}`}>
                                            {emailMessage.text}
                                        </p>
                                    )}
                                </div>

                                <div className="cf-officers-preview">
                                    <span className="cf-meta-label" style={{ display: 'block', marginBottom: 10 }}>
                                        Active Directors ({directors.length})
                                    </span>
                                    {directors.length === 0 ? (
                                        <p className="cf-muted-text">No active officers loaded.</p>
                                    ) : (
                                        <ul className="cf-officer-list">
                                            {directors.map((dir) => {
                                                const st = veriffStatus[dir.name] || 'idle';
                                                return (
                                                    <li key={dir.name} className="cf-officer-item">
                                                        <div>
                                                            <strong>{dir.name}</strong>
                                                            <span>{dir.role}</span>
                                                        </div>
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
                                                                    ? 'In Review'
                                                                    : 'Unverified'}
                                                        </span>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* ============================================================= */}
                {/* VIEW 2: CS01 PREPARATION & 4-STEP FILING WORKFLOW             */}
                {/* ============================================================= */}
                {view === 'preparation' && (
                    <div className="cf-content-stack">
                        {cs01FilingMessage && (
                            <div className={`cf-banner ${cs01FilingMessage.type === 'success' ? 'cf-banner-success' : 'cf-banner-error'}`}>
                                {cs01FilingMessage.text}
                            </div>
                        )}

                        {/* Step 1: Payment */}
                        <div className="cf-card">
                            <div className="cf-step-header">
                                <div className="cf-step-title-group">
                                    <span className={`cf-step-badge ${isPaid ? 'done' : ''}`}>1</span>
                                    <div>
                                        <h3 className="cf-card-title">Filing Fee Payment (£{displayFee})</h3>
                                        <p className="cf-card-desc">
                                            Includes the mandatory £50 Companies House statutory fee + £{Math.max(0, displayFee - 50)} filing &amp; automated reminder service.
                                        </p>
                                    </div>
                                </div>
                                <div>
                                    {isPaid ? (
                                        <span className="cf-status-chip cf-status-green">✓ Paid (£{displayFee})</span>
                                    ) : (
                                        <button
                                            type="button"
                                            onClick={handleStripePayment}
                                            disabled={paymentLoading}
                                            className="cf-btn cf-btn-emerald"
                                        >
                                            {paymentLoading ? 'Redirecting to Stripe…' : `Pay £${displayFee} Securely →`}
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Step 2: Director Identity Verification (Veriff) */}
                        <div className="cf-card">
                            <div className="cf-step-header">
                                <div className="cf-step-title-group">
                                    <span className={`cf-step-badge ${anyVeriffVerified ? 'done' : ''}`}>2</span>
                                    <div>
                                        <h3 className="cf-card-title">Director Identity Verification (Veriff)</h3>
                                        <p className="cf-card-desc">
                                            Complete quick UK Companies House ECCTA identity verification directly in-browser.
                                        </p>
                                    </div>
                                </div>
                                <div>
                                    {anyVeriffVerified ? (
                                        <span className="cf-status-chip cf-status-green">✓ Identity Verified</span>
                                    ) : anyVeriffSubmitted ? (
                                        <span className="cf-status-chip cf-status-blue">Submitted (Awaiting Review)</span>
                                    ) : (
                                        <span className="cf-status-chip cf-status-neutral">Pending</span>
                                    )}
                                </div>
                            </div>

                            {directors.length > 0 && (
                                <div className="cf-veriff-list">
                                    {directors.map((dir) => {
                                        const st = veriffStatus[dir.name] || 'idle';
                                        return (
                                            <div key={dir.name} className="cf-veriff-row">
                                                <div>
                                                    <div className="cf-veriff-name">{dir.name}</div>
                                                    <div className="cf-veriff-sub">
                                                        {dir.role} • Appointed {formatDate(dir.appointed_on)}
                                                    </div>
                                                </div>
                                                <div className="cf-veriff-actions">
                                                    {st === 'verified' ? (
                                                        <span className="cf-status-chip cf-status-green">✓ Verified</span>
                                                    ) : st === 'submitted' ? (
                                                        <span className="cf-status-chip cf-status-blue">Submitted</span>
                                                    ) : (
                                                        <button
                                                            type="button"
                                                            onClick={() => handleStartVeriffVerification(dir)}
                                                            disabled={st === 'loading' || st === 'in_progress'}
                                                            className="cf-btn cf-btn-blue-soft"
                                                        >
                                                            {st === 'loading'
                                                                ? 'Launching Veriff…'
                                                                : st === 'in_progress'
                                                                    ? 'Verification Open…'
                                                                    : 'Verify Identity →'}
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>

                        {/* Step 3 & 4: Pre-Filled CS01 Review & Direct Companies House Submission */}
                        <form onSubmit={handleFileConfirmationStatement} className="cf-card">
                            <div className="cf-step-header">
                                <div className="cf-step-title-group">
                                    <span className={`cf-step-badge ${isFiled ? 'done' : ''}`}>3</span>
                                    <div>
                                        <h3 className="cf-card-title">Review Pre-Filled CS01 &amp; File with Companies House</h3>
                                        <p className="cf-card-desc">
                                            Confirm that your company’s public register details below are accurate as of{' '}
                                            <strong>{formatDate(nextStatementMadeUpTo)}</strong>.
                                        </p>
                                    </div>
                                </div>
                                {isFiled && <span className="cf-status-chip cf-status-green">✓ Filed</span>}
                            </div>

                            <div className="cf-review-grid">
                                <div className="cf-review-item">
                                    <span className="cf-meta-label">Company Name &amp; Number</span>
                                    <p>{displayCompanyName} ({displayCompanyNumber})</p>
                                </div>
                                <div className="cf-review-item">
                                    <span className="cf-meta-label">Statement Made-Up Date</span>
                                    <p>{formatDate(nextStatementMadeUpTo)}</p>
                                </div>
                                <div className="cf-review-item">
                                    <span className="cf-meta-label">Registered Office Address</span>
                                    <p>{formatAddress(chProfile?.registered_office_address)}</p>
                                </div>
                                <div className="cf-review-item">
                                    <span className="cf-meta-label">SIC Codes</span>
                                    <p>{(chProfile?.sic_codes || []).join(', ') || 'On file with Companies House'}</p>
                                </div>
                            </div>

                            <label className="cf-checkbox-box">
                                <input
                                    type="checkbox"
                                    checked={cs01Confirmed}
                                    onChange={(e) => setCs01Confirmed(e.target.checked)}
                                    disabled={isFiled}
                                />
                                <span>
                                    I confirm that all information required to be delivered by the company pursuant to section 853A of the Companies Act 2006 for the confirmation period ending{' '}
                                    <strong>{formatDate(nextStatementMadeUpTo)}</strong> has been delivered or is being delivered with this statement.
                                </span>
                            </label>

                            <div className="cf-submit-bar">
                                <button
                                    type="submit"
                                    disabled={cs01FilingLoading || isFiled}
                                    className="cf-btn cf-btn-emerald"
                                >
                                    {isFiled
                                        ? '✓ Confirmation Statement Submitted'
                                        : cs01FilingLoading
                                            ? 'Submitting to Companies House…'
                                            : 'Approve & Submit CS01 to Companies House →'}
                                </button>
                            </div>
                        </form>
                    </div>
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
                {/* VIEW 5: ACCOUNT & PASSWORD SECURITY                           */}
                {/* ============================================================= */}
                {view === 'password' && (
                    <div className="cf-card" style={{ maxWidth: 560 }}>
                        <div className="cf-card-header">
                            <div>
                                <h2 className="cf-card-title">Account &amp; Password Security</h2>
                                <p className="cf-card-desc">
                                    Update your portal login password for {clientSession.email}.
                                </p>
                            </div>
                        </div>

                        {pwdMessage && (
                            <div className={`cf-banner ${pwdMessage.type === 'success' ? 'cf-banner-success' : 'cf-banner-error'}`}>
                                {pwdMessage.text}
                            </div>
                        )}

                        <form onSubmit={handleChangePasswordInPortal} className="cf-auth-body" style={{ marginTop: 16 }}>
                            <div className="cf-field">
                                <label htmlFor="cur-pwd">Current Password</label>
                                <input
                                    id="cur-pwd"
                                    type="password"
                                    required
                                    value={currentPwd}
                                    onChange={(e) => setCurrentPwd(e.target.value)}
                                    className="cf-input"
                                />
                            </div>
                            <div className="cf-field">
                                <label htmlFor="portal-new-pwd">New Password (min. 6 characters)</label>
                                <input
                                    id="portal-new-pwd"
                                    type="password"
                                    required
                                    minLength={6}
                                    value={newPwd}
                                    onChange={(e) => setNewPwd(e.target.value)}
                                    className="cf-input"
                                />
                            </div>
                            <div className="cf-field">
                                <label htmlFor="portal-confirm-pwd">Confirm New Password</label>
                                <input
                                    id="portal-confirm-pwd"
                                    type="password"
                                    required
                                    minLength={6}
                                    value={confirmNewPwd}
                                    onChange={(e) => setConfirmNewPwd(e.target.value)}
                                    className="cf-input"
                                />
                            </div>
                            <button type="submit" disabled={pwdSaving} className="cf-btn cf-btn-emerald">
                                {pwdSaving ? 'Updating Password…' : 'Update Password'}
                            </button>
                        </form>
                    </div>
                )}
            </main>
        </div>
    );
}

// =============================================================================
// EMBEDDED LIGHT-MODE SAAS STYLES (MATCHING INFO PAGE SCREENSHOT)
// =============================================================================
function PortalStyles() {
    return (
        <style>{`
            @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');

            .cf-portal-root {
                min-height: 100vh;
                background-color: #f8fafc;
                color: #0f172a;
                font-family: 'Inter', system-ui, -apple-system, sans-serif;
                -webkit-font-smoothing: antialiased;
            }

            .cf-portal-root *, .cf-portal-root *::before, .cf-portal-root *::after {
                box-sizing: border-box;
            }

            /* Top Navigation Bar */
            .cf-navbar {
                position: sticky;
                top: 0;
                z-index: 40;
                width: 100%;
                background: rgba(255, 255, 255, 0.96);
                backdrop-filter: blur(8px);
                border-bottom: 1px solid #e2e8f0;
            }

            .cf-nav-inner {
                max-width: 1280px;
                margin: 0 auto;
                padding: 12px 24px;
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 16px;
            }

            .cf-brand {
                display: inline-flex;
                align-items: center;
                gap: 12px;
                text-decoration: none;
            }

            .cf-logo-box {
                width: 56px;
                height: 44px;
                border-radius: 10px;
                border: 1px solid #e2e8f0;
                background: #f5f7f8;
                padding: 5px;
                display: flex;
                align-items: center;
                justify-content: center;
            }

            .cf-brand-text {
                font-size: 19px;
                font-weight: 800;
                letter-spacing: -0.02em;
                color: #0f172a;
            }

            .cf-brand-text span {
                color: #2563eb;
            }

            .cf-nav-links {
                display: flex;
                align-items: center;
                gap: 6px;
            }

            .cf-nav-pill {
                border: 1px solid transparent;
                background: transparent;
                color: #475569;
                font-family: inherit;
                font-size: 14px;
                font-weight: 500;
                padding: 8px 14px;
                border-radius: 8px;
                cursor: pointer;
                transition: all 0.15s ease;
            }

            .cf-nav-pill:hover {
                background: #f1f5f9;
                color: #0f172a;
            }

            .cf-nav-pill.active {
                background: #eff6ff;
                border-color: #bfdbfe;
                color: #1d4ed8;
                font-weight: 600;
            }

            .cf-nav-actions {
                display: flex;
                align-items: center;
                gap: 10px;
            }

            .cf-mobile-drawer {
                border-top: 1px solid #e2e8f0;
                background: #ffffff;
                padding: 12px 20px 16px;
                display: flex;
                flex-direction: column;
                gap: 6px;
            }

            .cf-mobile-nav-item {
                text-align: left;
                border: none;
                background: transparent;
                padding: 10px 12px;
                border-radius: 8px;
                font-size: 14px;
                font-weight: 500;
                color: #334155;
                cursor: pointer;
            }

            .cf-mobile-nav-item.active {
                background: #eff6ff;
                color: #1d4ed8;
                font-weight: 600;
            }

            /* Buttons */
            .cf-btn {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                gap: 6px;
                font-family: inherit;
                font-size: 14px;
                font-weight: 600;
                padding: 9px 16px;
                border-radius: 8px;
                border: 1px solid transparent;
                cursor: pointer;
                text-decoration: none;
                transition: all 0.15s ease;
            }

            .cf-btn:disabled {
                opacity: 0.6;
                cursor: not-allowed;
            }

            .cf-btn-full {
                width: 100%;
                padding: 11px 18px;
            }

            .cf-btn-emerald {
                background: #059669;
                color: #ffffff;
                box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
            }

            .cf-btn-emerald:hover:not(:disabled) {
                background: #047857;
            }

            .cf-btn-secondary {
                background: #ffffff;
                border-color: #cbd5e1;
                color: #334155;
            }

            .cf-btn-secondary:hover:not(:disabled) {
                background: #f8fafc;
            }

            .cf-btn-blue-soft {
                background: #eff6ff;
                border-color: #bfdbfe;
                color: #1d4ed8;
            }

            .cf-btn-blue-soft:hover:not(:disabled) {
                background: #dbeafe;
            }

            .cf-btn-danger-soft {
                background: #fef2f2;
                border-color: #fecaca;
                color: #b91c1c;
            }

            .cf-btn-danger-soft:hover:not(:disabled) {
                background: #fee2e2;
            }

            .cf-link-btn {
                border: none;
                background: transparent;
                color: #2563eb;
                font-family: inherit;
                font-size: 13px;
                font-weight: 600;
                cursor: pointer;
                padding: 0;
            }

            .cf-link-btn:hover {
                text-decoration: underline;
            }

            /* Pill Badge */
            .cf-pill-badge {
                display: inline-flex;
                align-items: center;
                gap: 8px;
                padding: 5px 12px;
                border-radius: 8px;
                border: 1px solid #bfdbfe;
                background: #eff6ff;
                color: #1d4ed8;
                font-size: 12px;
                font-weight: 600;
                margin-bottom: 12px;
            }

            .cf-pill-dot {
                width: 7px;
                height: 7px;
                border-radius: 50%;
                background: #2563eb;
            }

            /* Auth Layout */
            .cf-auth-wrapper {
                max-width: 480px;
                margin: 48px auto;
                padding: 0 20px;
            }

            .cf-auth-card {
                background: #ffffff;
                border: 1px solid #e2e8f0;
                border-radius: 14px;
                padding: 32px;
                box-shadow: 0 4px 12px -2px rgba(15, 23, 42, 0.06);
            }

            .cf-auth-title {
                margin: 0 0 6px;
                font-size: 24px;
                font-weight: 800;
                letter-spacing: -0.02em;
                color: #0f172a;
            }

            .cf-auth-subtitle {
                margin: 0 0 20px;
                font-size: 14px;
                line-height: 1.5;
                color: #475569;
            }

            .cf-locked-meta {
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 12px;
                background: #f8fafc;
                border: 1px solid #e2e8f0;
                border-radius: 10px;
                padding: 12px 14px;
                margin-bottom: 18px;
            }

            .cf-meta-label {
                display: block;
                font-size: 11px;
                font-weight: 700;
                text-transform: uppercase;
                letter-spacing: 0.05em;
                color: #64748b;
            }

            .cf-meta-val {
                display: block;
                margin-top: 2px;
                font-size: 13px;
                font-weight: 700;
                color: #0f172a;
                word-break: break-all;
            }

            .cf-field {
                margin-bottom: 16px;
            }

            .cf-field label {
                display: block;
                font-size: 12px;
                font-weight: 600;
                text-transform: uppercase;
                letter-spacing: 0.04em;
                color: #475569;
                margin-bottom: 6px;
            }

            .cf-input {
                width: 100%;
                padding: 10px 12px;
                border-radius: 8px;
                border: 1px solid #cbd5e1;
                background: #ffffff;
                color: #0f172a;
                font-family: inherit;
                font-size: 14px;
            }

            .cf-input:focus {
                outline: none;
                border-color: #2563eb;
                box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.14);
            }

            .cf-auth-footer-links {
                margin-top: 16px;
                text-align: center;
            }

            /* ─── Sign-up funnel (deep-link onboarding) ─── */
            .cf-auth-wrapper-wide {
                max-width: 980px;
            }

            .cf-auth-card-wide {
                padding: 28px;
            }

            .cf-funnel {
                display: grid;
                grid-template-columns: minmax(0, 1.25fr) minmax(0, 0.75fr);
                gap: 28px;
                align-items: start;
            }

            .cf-step-track {
                display: flex;
                gap: 8px;
                margin-bottom: 20px;
            }

            .cf-step {
                flex: 1;
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 8px 10px;
                border-radius: 8px;
                border: 1px solid #e2e8f0;
                background: #f8fafc;
            }

            .cf-step-num {
                width: 22px;
                height: 22px;
                flex: 0 0 22px;
                border-radius: 50%;
                background: #e2e8f0;
                color: #475569;
                font-size: 11px;
                font-weight: 800;
                display: flex;
                align-items: center;
                justify-content: center;
            }

            .cf-step-label {
                display: flex;
                flex-direction: column;
                line-height: 1.25;
                font-size: 10.5px;
                font-weight: 600;
                color: #64748b;
            }

            .cf-step-label strong {
                font-size: 12px;
                font-weight: 800;
                color: #0f172a;
            }

            .cf-step.done {
                border-color: #bbf7d0;
                background: #f0fdf4;
            }

            .cf-step.done .cf-step-num {
                background: #059669;
                color: #ffffff;
            }

            .cf-step.current {
                border-color: #bfdbfe;
                background: #eff6ff;
            }

            .cf-step.current .cf-step-num {
                background: #2563eb;
                color: #ffffff;
            }

            .cf-company-card {
                border: 1px solid #e2e8f0;
                border-radius: 12px;
                overflow: hidden;
                margin-bottom: 18px;
            }

            .cf-company-card-head {
                display: flex;
                justify-content: space-between;
                gap: 12px;
                padding: 14px 16px;
                background: #f8fafc;
                border-bottom: 1px solid #e2e8f0;
            }

            .cf-company-card-name {
                font-size: 15px;
                font-weight: 800;
                color: #0f172a;
            }

            .cf-company-card-number {
                font-size: 12px;
                color: #64748b;
                margin-top: 2px;
            }

            .cf-status-pill {
                align-self: flex-start;
                padding: 3px 10px;
                border-radius: 999px;
                background: #f1f5f9;
                color: #475569;
                font-size: 11px;
                font-weight: 700;
                text-transform: capitalize;
                white-space: nowrap;
            }

            .cf-status-pill.is-active {
                background: #dcfce7;
                color: #15803d;
            }

            .cf-summary-grid {
                margin: 0;
                padding: 14px 16px;
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 12px 16px;
            }

            .cf-summary-grid dt {
                font-size: 10px;
                font-weight: 700;
                text-transform: uppercase;
                letter-spacing: 0.05em;
                color: #64748b;
            }

            .cf-summary-grid dd {
                margin: 2px 0 0;
                font-size: 13px;
                font-weight: 600;
                color: #0f172a;
                line-height: 1.4;
            }

            .cf-span-2 {
                grid-column: 1 / -1;
            }

            .cf-due-badge {
                display: inline-block;
                margin-left: 8px;
                padding: 2px 8px;
                border-radius: 999px;
                font-size: 10px;
                font-weight: 800;
                text-transform: uppercase;
                vertical-align: middle;
            }

            .cf-due-badge.is-soon {
                background: #fef3c7;
                color: #b45309;
            }

            .cf-due-badge.is-overdue {
                background: #fee2e2;
                color: #b91c1c;
            }

            .cf-hint {
                display: block;
                margin-top: 5px;
                font-size: 11px;
                color: #64748b;
            }

            .cf-btn-cta {
                padding: 13px 18px;
                font-size: 15px;
            }

            .cf-cta-note {
                margin: 8px 0 0;
                text-align: center;
                font-size: 12px;
                color: #475569;
            }

            .cf-trust-list {
                list-style: none;
                margin: 18px 0 0;
                padding: 14px 0 0;
                border-top: 1px solid #e2e8f0;
                display: grid;
                gap: 8px;
            }

            .cf-trust-list li {
                display: flex;
                gap: 8px;
                align-items: flex-start;
                font-size: 12.5px;
                color: #334155;
                line-height: 1.4;
            }

            .cf-check {
                color: #059669;
                font-weight: 800;
            }

            .cf-funnel-aside {
                position: sticky;
                top: 84px;
            }

            .cf-order-card {
                border: 1px solid #dbeafe;
                background: linear-gradient(180deg, #f8fbff, #ffffff);
                border-radius: 14px;
                padding: 20px;
            }

            .cf-order-kicker {
                font-size: 10px;
                font-weight: 800;
                letter-spacing: 0.08em;
                text-transform: uppercase;
                color: #2563eb;
            }

            .cf-order-title {
                margin: 4px 0 2px;
                font-size: 17px;
                font-weight: 800;
                color: #0f172a;
            }

            .cf-order-company {
                font-size: 12px;
                color: #64748b;
                margin-bottom: 16px;
            }

            .cf-order-row {
                display: flex;
                justify-content: space-between;
                gap: 10px;
                font-size: 12.5px;
                color: #475569;
                padding: 5px 0;
            }

            .cf-order-total {
                display: flex;
                justify-content: space-between;
                align-items: baseline;
                margin-top: 10px;
                padding-top: 10px;
                border-top: 1px solid #e2e8f0;
                font-size: 14px;
                font-weight: 700;
                color: #0f172a;
            }

            .cf-order-total strong {
                font-size: 26px;
                font-weight: 800;
                letter-spacing: -0.02em;
            }

            .cf-order-note {
                margin-top: 4px;
                font-size: 11px;
                color: #64748b;
                text-align: right;
            }

            .cf-order-divider {
                height: 1px;
                background: #e2e8f0;
                margin: 16px 0;
            }

            .cf-order-benefits {
                list-style: none;
                margin: 0;
                padding: 0;
                display: grid;
                gap: 7px;
            }

            .cf-order-benefits li {
                position: relative;
                padding-left: 18px;
                font-size: 12px;
                color: #334155;
                line-height: 1.4;
            }

            .cf-order-benefits li::before {
                content: '✓';
                position: absolute;
                left: 0;
                color: #059669;
                font-weight: 800;
            }

            .cf-guarantee {
                display: flex;
                gap: 10px;
                margin-top: 16px;
                padding: 10px 12px;
                border: 1px solid #e2e8f0;
                border-radius: 10px;
                background: #ffffff;
            }

            .cf-guarantee-icon {
                font-size: 16px;
                line-height: 1;
            }

            .cf-guarantee div {
                display: flex;
                flex-direction: column;
                gap: 1px;
            }

            .cf-guarantee strong {
                font-size: 12px;
                color: #0f172a;
            }

            .cf-guarantee span {
                font-size: 11px;
                color: #64748b;
            }

            @media (max-width: 860px) {
                .cf-funnel {
                    grid-template-columns: 1fr;
                    gap: 20px;
                }

                .cf-funnel-aside {
                    position: static;
                }

                .cf-auth-wrapper-wide {
                    padding: 0 14px;
                }

                .cf-auth-card-wide {
                    padding: 18px;
                }

                .cf-step-label {
                    display: none;
                }

                .cf-step {
                    justify-content: center;
                }

                .cf-summary-grid {
                    grid-template-columns: 1fr;
                }
            }

            /* Main Portal Layout */
            .cf-main-container {
                max-width: 1280px;
                margin: 0 auto;
                padding: 28px 24px 64px;
            }

            .cf-company-hero {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: space-between;
                gap: 20px;
                margin-bottom: 24px;
            }

            .cf-company-title {
                margin: 0;
                font-size: 28px;
                font-weight: 800;
                letter-spacing: -0.02em;
                color: #0f172a;
            }

            .cf-company-sub {
                margin: 6px 0 0;
                font-size: 14px;
                color: #475569;
            }

            /* Banners */
            .cf-banner {
                padding: 12px 16px;
                border-radius: 10px;
                font-size: 13px;
                font-weight: 500;
                margin-bottom: 20px;
                border: 1px solid;
            }

            .cf-banner-success {
                background: #ecfdf5;
                border-color: #a7f3d0;
                color: #065f46;
            }

            .cf-banner-error {
                background: #fef2f2;
                border-color: #fecaca;
                color: #991b1b;
            }


            /* KPI Cards (Matches Screenshot Bottom 3 Cards) */
            .cf-kpi-grid {
                display: grid;
                grid-template-columns: repeat(3, 1fr);
                gap: 16px;
                margin-bottom: 24px;
            }

            .cf-kpi-card {
                background: #ffffff;
                border: 1px solid #e2e8f0;
                border-radius: 12px;
                padding: 22px 24px;
                box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
            }

            .cf-kpi-label {
                display: block;
                font-size: 11px;
                font-weight: 700;
                letter-spacing: 0.05em;
                text-transform: uppercase;
                color: #64748b;
            }

            .cf-kpi-value {
                margin-top: 8px;
                font-size: 26px;
                font-weight: 800;
                letter-spacing: -0.02em;
            }

            .text-blue { color: #2563eb; }
            .text-emerald { color: #059669; }
            .text-slate { color: #0f172a; }
            .text-red { color: #dc2626; }

            .cf-kpi-hint {
                margin: 6px 0 0;
                font-size: 12px;
                color: #64748b;
            }

            /* Content Cards */
            .cf-content-stack {
                display: flex;
                flex-direction: column;
                gap: 20px;
            }

            .cf-two-col {
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 20px;
            }

            .cf-card {
                background: #ffffff;
                border: 1px solid #e2e8f0;
                border-radius: 12px;
                padding: 24px;
                box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
            }

            .cf-highlight-card {
                border-color: #bfdbfe;
                background: linear-gradient(to right, #ffffff, #f8fbff);
            }

            .cf-card-split {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: space-between;
                gap: 16px;
            }

            .cf-eyebrow {
                display: block;
                font-size: 11px;
                font-weight: 700;
                text-transform: uppercase;
                letter-spacing: 0.06em;
                margin-bottom: 4px;
            }

            .cf-card-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                padding-bottom: 14px;
                border-bottom: 1px solid #f1f5f9;
            }

            .cf-card-title {
                margin: 0;
                font-size: 17px;
                font-weight: 700;
                color: #0f172a;
            }

            .cf-card-desc {
                margin: 4px 0 0;
                font-size: 13px;
                color: #475569;
                line-height: 1.5;
            }

            /* Status Chips */
            .cf-status-chip {
                display: inline-flex;
                align-items: center;
                padding: 4px 10px;
                border-radius: 6px;
                font-size: 12px;
                font-weight: 600;
                white-space: nowrap;
            }

            .cf-status-green {
                background: #ecfdf5;
                color: #047857;
                border: 1px solid #a7f3d0;
            }

            .cf-status-blue {
                background: #eff6ff;
                color: #1d4ed8;
                border: 1px solid #bfdbfe;
            }

            .cf-status-neutral {
                background: #f1f5f9;
                color: #475569;
                border: 1px solid #e2e8f0;
            }

            /* Definition List */
            .cf-dl {
                margin: 14px 0 0;
            }

            .cf-dl-row {
                display: flex;
                justify-content: space-between;
                gap: 16px;
                padding: 10px 0;
                border-bottom: 1px solid #f1f5f9;
                font-size: 13px;
            }

            .cf-dl-row:last-child {
                border-bottom: none;
            }

            .cf-dl-row dt {
                color: #64748b;
                font-weight: 500;
            }

            .cf-dl-row dd {
                margin: 0;
                color: #0f172a;
                font-weight: 600;
                text-align: right;
            }

            /* Email & Officers Preview */
            .cf-email-box {
                margin-top: 16px;
                padding: 14px;
                border-radius: 10px;
                background: #f8fafc;
                border: 1px solid #e2e8f0;
            }

            .cf-email-box-top {
                display: flex;
                justify-content: space-between;
                align-items: center;
            }

            .cf-email-val {
                margin: 4px 0 0;
                font-size: 14px;
                font-weight: 600;
                color: #0f172a;
            }

            .cf-inline-form {
                margin-top: 8px;
                display: flex;
                gap: 8px;
            }

            .cf-mini-msg {
                margin: 8px 0 0;
                font-size: 12px;
                font-weight: 600;
            }

            .cf-officers-preview {
                margin-top: 18px;
            }

            .cf-officer-list {
                list-style: none;
                padding: 0;
                margin: 0;
                display: flex;
                flex-direction: column;
                gap: 8px;
            }

            .cf-officer-item {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 10px 12px;
                border-radius: 8px;
                border: 1px solid #e2e8f0;
                background: #ffffff;
                font-size: 13px;
            }

            .cf-officer-item strong {
                display: block;
                color: #0f172a;
            }

            .cf-officer-item span {
                font-size: 12px;
                color: #64748b;
            }

            /* Preparation Workflow Steps */
            .cf-step-header {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: space-between;
                gap: 16px;
            }

            .cf-step-title-group {
                display: flex;
                align-items: flex-start;
                gap: 14px;
            }

            .cf-step-badge {
                width: 30px;
                height: 30px;
                border-radius: 8px;
                background: #2563eb;
                color: #ffffff;
                font-size: 14px;
                font-weight: 700;
                display: inline-flex;
                align-items: center;
                justify-content: center;
                flex-shrink: 0;
            }

            .cf-step-badge.done {
                background: #059669;
            }

            .cf-veriff-list {
                margin-top: 16px;
                padding-top: 16px;
                border-top: 1px solid #f1f5f9;
                display: flex;
                flex-direction: column;
                gap: 10px;
            }

            .cf-veriff-row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: space-between;
                gap: 12px;
                padding: 12px 14px;
                border-radius: 8px;
                border: 1px solid #e2e8f0;
                background: #f8fafc;
            }

            .cf-veriff-name {
                font-size: 14px;
                font-weight: 700;
                color: #0f172a;
            }

            .cf-veriff-sub {
                font-size: 12px;
                color: #64748b;
                margin-top: 2px;
            }

            .cf-review-grid {
                margin-top: 18px;
                display: grid;
                grid-template-columns: 1fr 1fr;
                gap: 14px;
                padding: 16px;
                border-radius: 10px;
                background: #f8fafc;
                border: 1px solid #e2e8f0;
            }

            .cf-review-item p {
                margin: 4px 0 0;
                font-size: 13px;
                font-weight: 600;
                color: #0f172a;
            }

            .cf-checkbox-box {
                margin-top: 18px;
                display: flex;
                align-items: flex-start;
                gap: 10px;
                padding: 14px;
                border-radius: 10px;
                border: 1px solid #bfdbfe;
                background: #eff6ff;
                font-size: 13px;
                line-height: 1.5;
                color: #1e3a8a;
                cursor: pointer;
            }

            .cf-checkbox-box input {
                margin-top: 3px;
                accent-color: #2563eb;
            }

            .cf-submit-bar {
                margin-top: 18px;
                display: flex;
                justify-content: flex-end;
            }

            /* Data Tables */
            .cf-table-wrap {
                margin-top: 16px;
                overflow-x: auto;
            }

            .cf-table {
                width: 100%;
                border-collapse: collapse;
                text-align: left;
                font-size: 13px;
            }

            .cf-table th {
                padding: 11px 14px;
                background: #f8fafc;
                border-bottom: 1px solid #e2e8f0;
                font-size: 11px;
                font-weight: 700;
                text-transform: uppercase;
                letter-spacing: 0.05em;
                color: #64748b;
            }

            .cf-table td {
                padding: 12px 14px;
                border-bottom: 1px solid #f1f5f9;
                color: #334155;
            }

            .cf-table tr:hover td {
                background: #f8fafc;
            }

            .cf-muted-text {
                font-size: 13px;
                color: #64748b;
            }

            @media (max-width: 900px) {
                .cf-kpi-grid {
                    grid-template-columns: 1fr;
                }
                .cf-two-col, .cf-review-grid {
                    grid-template-columns: 1fr;
                }
            }
        `}</style>
    );
}

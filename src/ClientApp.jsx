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
    import.meta.env.VITE_VERIFF_SESSION_URL || '/api/create-veriff-session';
// Fallback to the original Supabase Edge Function if the Vercel endpoint is
// not configured yet (or when running without Vercel functions locally).
const VERIFF_SESSION_URLS = [
    VERIFF_SESSION_URL,
    `${SUPABASE_URL}/functions/v1/create-veriff-session`,
].filter((url, index, list) => url && list.indexOf(url) === index);
const STRIPE_CHECKOUT_URL =
    import.meta.env.VITE_STRIPE_CHECKOUT_URL || `${SUPABASE_URL}/functions/v1/create-stripe-checkout`;
const FILE_CS01_URL =
    import.meta.env.VITE_FILE_CS01_URL || `${SUPABASE_URL}/functions/v1/file-confirmation-statement`;
// Server-side bridge for `director_verifications` (the anon key has no access
// to that table). Implemented in api/director-verifications.js.
const DIRECTOR_VERIFICATIONS_API =
    import.meta.env.VITE_DIRECTOR_VERIFICATIONS_API || '/api/director-verifications';

// Free 15-minute consultation (same Cal.com event as the marketing page)
const CAL_BOOKING_URL = 'https://cal.com/michael-berger-3t4gnk/15min';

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

// Companies House codes: the company authentication code is 6 characters,
// a director's personal code is 11 characters. People copy them from letters,
// so strip whitespace (and hyphens for personal codes) and uppercase.
function normaliseAuthCode(value) {
    return String(value || '')
        .replace(/\s/g, '')
        .toUpperCase();
}
function isValidAuthCode(value) {
    return /^[A-Z0-9]{6}$/.test(normaliseAuthCode(value));
}
function normalisePersonalCode(value) {
    return String(value || '')
        .replace(/[\s-]/g, '')
        .toUpperCase();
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
        <a href="/" className="cf-brand">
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

    // Client session state (persisted in localStorage)
    const [clientSession, setClientSession] = useState(() => {
        try {
            const saved = localStorage.getItem(CLIENT_STORAGE_KEY);
            if (!saved) return null;
            const parsed = JSON.parse(saved);
            const { companyNumber, email } = getUrlParams();
            if (
                companyNumber &&
                email &&
                (parsed.company_number?.toUpperCase() !== companyNumber ||
                    parsed.email?.toLowerCase() !== email)
            ) {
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
    // Personal codes of directors who verified on GOV.UK One Login themselves.
    // Kept in memory only for this session — never written to storage.
    const [personalCodes, setPersonalCodes] = useState({});
    // The client company's own Companies House authentication code. Used once
    // for the filing and never stored or logged.
    const [companyAuthCode, setCompanyAuthCode] = useState('');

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

    // A director is cleared to be filed when Veriff has verified them, or when
    // they gave the personal code from their own GOV.UK One Login verification.
    // Change ACCEPT_SUBMITTED_VERIFF to true to treat "submitted" (Veriff review
    // pending) as good enough as well.
    const ACCEPT_SUBMITTED_VERIFF = false;
    const isDirectorCleared = (dir) => {
        if (!dir?.name) return false;
        const status = veriffStatus[dir.name];
        if (status === 'verified') return true;
        if (ACCEPT_SUBMITTED_VERIFF && status === 'submitted') return true;
        return Boolean((personalCodes[dir.name] || '').trim());
    };
    const unverifiedDirectors = directors.filter((dir) => !isDirectorCleared(dir));
    const allDirectorsCleared = directors.length === 0 || unverifiedDirectors.length === 0;
    const displayFee = serviceFee !== null && serviceFee !== undefined ? Number(serviceFee) : 75;
    const stepsVisible = showFilingSteps || alreadyApproved || isPaid || isFiled;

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

    // ─── Check if user already has a password in `users` table ───
    useEffect(() => {
        if (clientSession) return;
        if (!urlParams.companyNumber || !urlParams.email) {
            setAuthMode('missingParams');
            return;
        }

        const checkUserAccount = async () => {
            setAuthMode('checking');
            setAuthError(null);

            try {
                const res = await fetch(
                    `${SUPABASE_URL}/rest/v1/users?company_number=eq.${encodeURIComponent(
                        urlParams.companyNumber
                    )}&email=eq.${encodeURIComponent(urlParams.email)}&select=*&limit=1`,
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
    }, [clientSession, urlParams.companyNumber, urlParams.email]);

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
                    `${DIRECTOR_VERIFICATIONS_API}?company_number=${encodeURIComponent(cleanNum)}`,
                    { method: 'GET', headers: { Accept: 'application/json' } }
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
                try {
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
                } catch (parseErr) {
                    console.warn('[Load Director Verifications Warning]', parseErr);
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
                    message: `Your password for company ${companyNumber} on companyfiling.online was updated. If you did not make this change, please contact support@companyfiling.online immediately.`,
                }),
            });
            return res.ok;
        } catch (err) {
            console.warn('[Email Notification Warning]', err);
            return false;
        }
    };

    // ─── Save Veriff verification status via the server-side bridge ───
    const saveDirectorVerificationStatus = async ({ sessionId, companyNumber, directorName, status }) => {
        if (!sessionId || !companyNumber || !directorName) return;

        try {
            const res = await fetch(DIRECTOR_VERIFICATIONS_API, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    session_id: sessionId,
                    company_number: companyNumber.trim().toUpperCase(),
                    director_name: directorName,
                    status,
                }),
            });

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
            const requestBody = JSON.stringify({
                company_number: displayCompanyNumber,
                company_name: displayCompanyName,
                director_name: director.name,
                first_name: firstName,
                last_name: lastName,
                email: targetEmail,
                callback_url: window.location.href,
            });

            let data = null;
            const failures = [];

            for (const endpoint of VERIFF_SESSION_URLS) {
                try {
                    const res = await fetch(endpoint, {
                        method: 'POST',
                        headers: supabaseHeaders,
                        body: requestBody,
                    });
                    const raw = await res.text();
                    let json = null;
                    try {
                        json = raw ? JSON.parse(raw) : null;
                    } catch {
                        json = null;
                    }
                    const url = json?.url || json?.verification?.url;
                    if (res.ok && url) {
                        data = json;
                        break;
                    }
                    const message =
                        json?.error ||
                        json?.message ||
                        raw ||
                        `Veriff session error (${res.status})`;
                    failures.push(`${res.status}: ${message}`);
                } catch (err) {
                    failures.push(err?.message || String(err));
                }
            }

            if (!data) {
                const detail =
                    failures.find((f) => /not active|1804/i.test(f)) ||
                    failures[failures.length - 1] ||
                    'No Veriff endpoint responded.';
                if (/not active|1804/i.test(detail)) {
                    throw new Error(
                        'Identity verification is temporarily unavailable because the Veriff integration is not active (code 1804). Please contact support@companyfiling.online.'
                    );
                }
                throw new Error(`Veriff session error: ${detail}`);
            }

            const verificationUrl = data?.url || data?.verification?.url;
            const sessionId = data?.sessionId || data?.verification?.id || null;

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

        // ACSP gate: never submit a statement while a director is unverified.
        if (!allDirectorsCleared) {
            setCs01FilingMessage({
                type: 'error',
                text: `Every director needs a verified identity or a personal code before we can file. Still missing: ${unverifiedDirectors
                    .map((dir) => dir.name)
                    .join(', ')}.`,
            });
            return;
        }

        // The company's own Companies House authentication code is what
        // authorises this filing. Never fall back to a server-side default.
        const authCode = normaliseAuthCode(companyAuthCode);
        if (!isValidAuthCode(authCode)) {
            setCs01FilingMessage({
                type: 'error',
                text: 'Enter your company\'s 6-character Companies House authentication code before submitting.',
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
                    directors: directors.map((d) => {
                        const personalCode = normalisePersonalCode(personalCodes[d.name]);
                        const entry = {
                            name: d.name,
                            role: d.role,
                            verification_status: veriffStatus[d.name] || 'idle',
                        };
                        if (personalCode) entry.personal_code = personalCode;
                        return entry;
                    }),
                    authentication_code: authCode,
                    amount_paid: displayFee,
                }),
            });

            // The code is used once and then forgotten.
            setCompanyAuthCode('');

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

            if (existingUser?.id) {
                const res = await fetch(`${SUPABASE_URL}/rest/v1/users?id=eq.${existingUser.id}`, {
                    method: 'PATCH',
                    headers: { ...supabaseHeaders, Prefer: 'return=representation' },
                    body: JSON.stringify({ password_hash: hashed }),
                });
                if (!res.ok) throw new Error(`Could not save password (${res.status}).`);
                const data = await res.json();
                savedUser = Array.isArray(data) ? data[0] : existingUser;
            } else {
                const res = await fetch(`${SUPABASE_URL}/rest/v1/users`, {
                    method: 'POST',
                    headers: { ...supabaseHeaders, Prefer: 'return=representation' },
                    body: JSON.stringify({
                        company_number: urlParams.companyNumber,
                        email: urlParams.email,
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
                email: urlParams.email,
            };
            localStorage.setItem(CLIENT_STORAGE_KEY, JSON.stringify(sessionPayload));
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

        setAuthLoading(true);
        try {
            const hashed = await hashPassword(passwordInput);
            const res = await fetch(
                `${SUPABASE_URL}/rest/v1/users?company_number=eq.${encodeURIComponent(
                    urlParams.companyNumber
                )}&email=eq.${encodeURIComponent(urlParams.email)}&select=*&limit=1`,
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
                email: urlParams.email,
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

        setAuthLoading(true);
        try {
            const hashed = await hashPassword(passwordInput);
            const res = await fetch(
                `${SUPABASE_URL}/rest/v1/users?company_number=eq.${encodeURIComponent(
                    urlParams.companyNumber
                )}&email=eq.${encodeURIComponent(urlParams.email)}`,
                {
                    method: 'PATCH',
                    headers: { ...supabaseHeaders, Prefer: 'return=representation' },
                    body: JSON.stringify({ password_hash: hashed }),
                }
            );

            if (!res.ok) throw new Error(`Password reset failed (${res.status}).`);
            await sendPasswordChangeEmail(urlParams.email, urlParams.companyNumber);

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
                        <a href="/" className="cf-btn cf-btn-secondary">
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
                                    Please enter your UK company number and email address on the home page to launch your client portal.
                                </p>
                                <a href="/#get-started" className="cf-btn cf-btn-emerald cf-btn-full" style={{ marginTop: 20 }}>
                                    Go to Company Lookup →
                                </a>
                            </div>
                        )}

                        {authMode === 'firstVisit' && (
                            <form onSubmit={handleCreatePasswordAndLogin} className="cf-auth-body">
                                <h1 className="cf-auth-title">Set Your Portal Password</h1>
                                <p className="cf-auth-subtitle">
                                    Create a password to review and approve the Confirmation Statement (CS01) for your company.
                                </p>

                                <div className="cf-locked-meta">
                                    <div>
                                        <span className="cf-meta-label">Company Number</span>
                                        <span className="cf-meta-val">{urlParams.companyNumber}</span>
                                    </div>
                                    <div>
                                        <span className="cf-meta-label">Registered Email</span>
                                        <span className="cf-meta-val">{urlParams.email}</span>
                                    </div>
                                </div>

                                {authError && <div className="cf-banner cf-banner-error">{authError}</div>}

                                <div className="cf-field">
                                    <label htmlFor="new-password">Create Password (min. 6 characters)</label>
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
                                    <label htmlFor="confirm-password">Confirm Password</label>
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

                                <button type="submit" disabled={authLoading} className="cf-btn cf-btn-emerald cf-btn-full">
                                    {authLoading ? 'Creating Account…' : 'Create Password & Enter Portal →'}
                                </button>
                            </form>
                        )}

                        {authMode === 'login' && (
                            <form onSubmit={handleLogin} className="cf-auth-body">
                                <h1 className="cf-auth-title">Sign In to Client Portal</h1>
                                <p className="cf-auth-subtitle">
                                    Enter your password to manage your UK Confirmation Statement filing.
                                </p>

                                <div className="cf-locked-meta">
                                    <div>
                                        <span className="cf-meta-label">Company Number</span>
                                        <span className="cf-meta-val">{urlParams.companyNumber}</span>
                                    </div>
                                    <div>
                                        <span className="cf-meta-label">Email</span>
                                        <span className="cf-meta-val">{urlParams.email}</span>
                                    </div>
                                </div>

                                {authError && <div className="cf-banner cf-banner-error">{authError}</div>}
                                {authSuccess && <div className="cf-banner cf-banner-success">{authSuccess}</div>}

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

                                <button type="submit" disabled={authLoading} className="cf-btn cf-btn-emerald cf-btn-full">
                                    {authLoading ? 'Signing In…' : 'Sign In to Portal →'}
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
                                    Set a new password for <strong>{urlParams.companyNumber}</strong>. An email confirmation will be sent to <strong>{urlParams.email}</strong>.
                                </p>

                                {authError && <div className="cf-banner cf-banner-error">{authError}</div>}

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
                        <a
                            href={CAL_BOOKING_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="cf-btn cf-btn-secondary"
                        >
                            Book a free 15-min call
                        </a>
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
                                        Flat <strong>£{displayFee}</strong> fee (includes the mandatory £50 Companies House statutory fee). Review your pre-filled register details, check the directors, and submit when you are ready.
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

                        {/* Free consultation (Cal.com) */}
                        <section className="cf-card cf-consult-card" aria-labelledby="consult-title">
                            <div className="cf-card-split">
                                <div>
                                    <span className="cf-eyebrow text-emerald">Free 15-minute consultation</span>
                                    <h2 id="consult-title" className="cf-card-title">
                                        Questions before you file? Talk to a real person.
                                    </h2>
                                    <p className="cf-card-desc">
                                        Not sure what counts as a change, or whether you need our help at all? Book a free,
                                        no-obligation call with the two people who run companyfiling.online.
                                    </p>

                                    <div className="cf-consult-team">
                                        <div className="cf-consult-person">
                                            <span className="cf-consult-avatar">
                                                <img src="/team/norman-elliott.jpg" alt="Norman Elliott" width="40" height="40" loading="lazy" />
                                            </span>
                                            <span className="cf-consult-person-text">
                                                <strong>Norman Elliott</strong>
                                                <span>Co-founder &amp; developer</span>
                                            </span>
                                        </div>
                                        <div className="cf-consult-person">
                                            <span className="cf-consult-avatar">
                                                <img src="/team/michael-berger.jpg" alt="Michael Berger" width="40" height="40" loading="lazy" />
                                            </span>
                                            <span className="cf-consult-person-text">
                                                <strong>Michael Berger</strong>
                                                <span>Co-founder &amp; developer</span>
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                <div className="cf-card-actions cf-consult-actions">
                                    <a
                                        href={CAL_BOOKING_URL}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="cf-btn cf-btn-emerald"
                                    >
                                        Book a free call →
                                    </a>
                                    <span className="cf-consult-note">15 minutes · free · no obligation</span>
                                </div>
                            </div>
                        </section>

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
                                            Your identity is checked by our provider Veriff, directly in the browser.
                                            Already verified through GOV.UK One Login? Enter your personal code instead.
                                        </p>
                                    </div>
                                </div>
                                <div>
                                    {allDirectorsCleared && directors.length > 0 ? (
                                        <span className="cf-status-chip cf-status-green">✓ Cleared to file</span>
                                    ) : anyVeriffVerified ? (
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
                                    {directors.map((dir, index) => {
                                        const st = veriffStatus[dir.name] || 'idle';
                                        const codeEntered = Boolean((personalCodes[dir.name] || '').trim());
                                        return (
                                            <div key={dir.name} className="cf-veriff-row">
                                                <div>
                                                    <div className="cf-veriff-name">{dir.name}</div>
                                                    <div className="cf-veriff-sub">
                                                        {dir.role} • Appointed {formatDate(dir.appointed_on)}
                                                    </div>
                                                    {st !== 'verified' && (
                                                        <div className="cf-personal-code">
                                                            <label htmlFor={`personal-code-${index}`}>
                                                                Already verified on GOV.UK? Enter the personal code
                                                            </label>
                                                            <input
                                                                id={`personal-code-${index}`}
                                                                className="cf-input"
                                                                type="text"
                                                                autoComplete="off"
                                                                spellCheck="false"
                                                                required
                                                                value={personalCodes[dir.name] || ''}
                                                                onChange={(event) =>
                                                                    setPersonalCodes((prev) => ({
                                                                        ...prev,
                                                                        [dir.name]: normalisePersonalCode(event.target.value),
                                                                    }))
                                                                }
                                                                placeholder="11-character personal code"
                                                            />
                                                        </div>
                                                    )}
                                                </div>
                                                <div className="cf-veriff-actions">
                                                    {st === 'verified' ? (
                                                        <span className="cf-status-chip cf-status-green">✓ Verified</span>
                                                    ) : codeEntered ? (
                                                        <span className="cf-status-chip cf-status-green">Code entered</span>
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
                                    {!allDirectorsCleared && (
                                        <p className="cf-veriff-hint">
                                            Filing stays blocked until every director is verified or has a personal
                                            code entered here.
                                        </p>
                                    )}
                                </div>
                            )}
                        </div>

                        {/* Step 3 & 4: Pre-Filled CS01 Review & Direct Companies House Submission */}
                        <form onSubmit={handleFileConfirmationStatement} className="cf-card" noValidate>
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

                            <div className="cf-auth-code-field">
                                <label htmlFor="company-auth-code">
                                    Your company&apos;s Companies House authentication code
                                </label>
                                <input
                                    id="company-auth-code"
                                    className="cf-input"
                                    type="text"
                                    autoComplete="off"
                                    spellCheck="false"
                                    required
                                    value={companyAuthCode}
                                    onChange={(event) =>
                                        setCompanyAuthCode(normaliseAuthCode(event.target.value))
                                    }
                                    placeholder="6 characters"
                                    aria-invalid={
                                        companyAuthCode.length > 0 && !isValidAuthCode(companyAuthCode)
                                            ? true
                                            : undefined
                                    }
                                />
                                <p className="cf-auth-code-hint">
                                    The 6-character code Companies House posted to your registered office. It
                                    authorises this filing. We use it once for this submission and do not store it.
                                </p>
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
            /* Inter is self-hosted in /public/fonts — no request to Google Fonts. */
            @font-face {
                font-family: 'Inter';
                font-style: normal;
                font-weight: 400 800;
                font-display: swap;
                src: url('/fonts/inter-latin.woff2') format('woff2');
            }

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

            .cf-hero-cta-group {
                display: flex;
                flex-wrap: wrap;
                gap: 10px;
            }

            /* Free consultation card (Cal.com) */
            .cf-consult-card {
                border-color: #a7f3d0;
                background: linear-gradient(to right, #ffffff, #f7fffb);
            }

            .cf-consult-team {
                display: flex;
                flex-wrap: wrap;
                gap: 10px 20px;
                margin-top: 14px;
            }

            .cf-consult-person {
                display: flex;
                align-items: center;
                gap: 10px;
            }

            .cf-consult-avatar {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 40px;
                height: 40px;
                flex-shrink: 0;
                overflow: hidden;
                border-radius: 999px;
                border: 1px solid #cbd5e1;
                background: #f1f5f9;
                color: #94a3b8;
            }

            .cf-consult-avatar img {
                width: 100%;
                height: 100%;
                object-fit: cover;
                display: block;
            }

            .cf-consult-person-text {
                display: flex;
                flex-direction: column;
                font-size: 12px;
                line-height: 1.3;
                color: #64748b;
            }

            .cf-consult-person-text strong {
                font-size: 13px;
                color: #0f172a;
            }

            .cf-consult-actions {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 6px;
            }

            .cf-consult-actions .cf-btn {
                white-space: nowrap;
            }

            .cf-consult-note {
                font-size: 12px;
                color: #64748b;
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

            .cf-personal-code {
                margin-top: 10px;
            }

            .cf-personal-code label {
                display: block;
                font-size: 11px;
                font-weight: 600;
                text-transform: uppercase;
                letter-spacing: 0.04em;
                color: #64748b;
                margin-bottom: 4px;
            }

            .cf-personal-code .cf-input {
                padding: 7px 10px;
                font-size: 13px;
                max-width: 260px;
            }

            .cf-veriff-hint {
                margin-top: 10px;
                font-size: 12px;
                color: #b45309;
            }

            .cf-auth-code-field {
                margin-top: 18px;
            }

            .cf-auth-code-field label {
                display: block;
                font-size: 12px;
                font-weight: 600;
                color: #334155;
                margin-bottom: 6px;
            }

            .cf-auth-code-field .cf-input {
                max-width: 220px;
                text-transform: uppercase;
                letter-spacing: 0.08em;
            }

            .cf-auth-code-hint {
                margin-top: 6px;
                font-size: 12px;
                color: #64748b;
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
                .cf-consult-actions {
                    align-items: stretch;
                    width: 100%;
                }
                .cf-consult-actions .cf-btn {
                    width: 100%;
                }
                .cf-consult-note {
                    text-align: center;
                }
                /* Keep the navbar inside the viewport on phones */
                .cf-nav-inner {
                    gap: 10px;
                    padding: 10px 16px;
                }
                .cf-brand {
                    min-width: 0;
                }
                .cf-logo-box {
                    width: 46px;
                    height: 38px;
                    flex-shrink: 0;
                }
                .cf-brand-text {
                    font-size: 16px;
                    white-space: nowrap;
                    overflow: hidden;
                    text-overflow: ellipsis;
                }
                .cf-nav-actions {
                    flex-shrink: 0;
                }
            }
        `}</style>
    );
}

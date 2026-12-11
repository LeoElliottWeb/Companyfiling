import React, { useEffect, useRef, useState } from 'react';
import { isAuthConfigured, supabase } from '../lib/supabaseClient.js';

// Sign in without a password: we email a one-time code, the customer types it in.
//
// The code length is a Supabase project setting (6 by default), so the field accepts
// 6 to 10 digits rather than assuming a number.

const CODE_PATTERN = /^\d{6,10}$/;
const RESEND_SECONDS = 60;

export default function SignIn({ initialEmail = '', companyNumber = '', onSignedIn }) {
    const [step, setStep] = useState('email');
    const [email, setEmail] = useState(initialEmail);
    const [code, setCode] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [notice, setNotice] = useState(null);
    const [secondsLeft, setSecondsLeft] = useState(0);
    const codeRef = useRef(null);

    useEffect(() => {
        if (secondsLeft <= 0) return undefined;
        const timer = setTimeout(() => setSecondsLeft((value) => value - 1), 1000);
        return () => clearTimeout(timer);
    }, [secondsLeft]);

    useEffect(() => {
        if (step === 'code') codeRef.current?.focus();
    }, [step]);

    if (!isAuthConfigured) {
        return (
            <div className="cf-auth-body">
                <h1 className="cf-auth-title">Sign-in is not available on this build</h1>
                <p className="cf-auth-subtitle">
                    This deployment is missing its account settings. Please contact us and we will
                    file for you.
                </p>
            </div>
        );
    }

    const sendCode = async (event) => {
        event?.preventDefault();
        const address = email.trim().toLowerCase();

        setError(null);
        setNotice(null);

        if (!address || !address.includes('@')) {
            setError('Enter the email address we should send your code to.');
            return;
        }

        setBusy(true);
        try {
            const { error: authError } = await supabase.auth.signInWithOtp({
                email: address,
                options: { shouldCreateUser: true },
            });
            if (authError) throw authError;

            // When the account does not exist yet, Supabase resolves without sending
            // anything unless sign-ups are open. Say the same thing either way, so we
            // never confirm whether an address is already registered.
            setEmail(address);
            setStep('code');
            setSecondsLeft(RESEND_SECONDS);
            setCode('');
            setNotice(`We've sent a sign-in code to ${address}. It can take a minute to arrive.`);
        } catch (err) {
            setError(describeError(err, 'send'));
        } finally {
            setBusy(false);
        }
    };

    const verifyCode = async (event) => {
        event.preventDefault();
        const token = code.replace(/\s+/g, '');

        setError(null);

        if (!CODE_PATTERN.test(token)) {
            setError('Enter the code from the email. It is a number, usually 6 digits.');
            return;
        }

        setBusy(true);
        try {
            const { data, error: authError } = await supabase.auth.verifyOtp({
                email,
                token,
                type: 'email',
            });
            if (authError) throw authError;
            if (!data?.session) throw new Error('That code could not be used. Please ask for a new one.');

            setCode('');
            onSignedIn?.(data.session);
        } catch (err) {
            setError(describeError(err, 'verify'));
        } finally {
            setBusy(false);
        }
    };

    const useDifferentEmail = () => {
        setStep('email');
        setCode('');
        setError(null);
        setNotice(null);
        setSecondsLeft(0);
    };

    const emailStep = (
        <form onSubmit={sendCode} className="cf-auth-body">
            <h1 className="cf-auth-title">Sign in to your filing portal</h1>
            <p className="cf-auth-subtitle">
                We send a one-time code to your email. There is no password to remember.
            </p>

            {companyNumber && (
                <div className="cf-locked-meta">
                    <div>
                        <span className="cf-meta-label">Company number</span>
                        <span className="cf-meta-val">{companyNumber}</span>
                    </div>
                </div>
            )}

            {error && (
                <div className="cf-banner cf-banner-error" role="alert">
                    {error}
                </div>
            )}

            <div className="cf-field">
                <label htmlFor="signin-email">Email address</label>
                <input
                    id="signin-email"
                    type="email"
                    name="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@company.co.uk"
                    className="cf-input"
                />
            </div>

            <button type="submit" disabled={busy} className="cf-btn cf-btn-emerald cf-btn-full">
                {busy ? 'Sending your code…' : 'Email me a sign-in code'}
            </button>
        </form>
    );

    const codeStep = (
        <form onSubmit={verifyCode} className="cf-auth-body">
            <h1 className="cf-auth-title">Enter your sign-in code</h1>
            <p className="cf-auth-subtitle">
                We sent a code to <strong>{email}</strong>. It expires in about an hour.
            </p>

            {notice && <div className="cf-banner cf-banner-success">{notice}</div>}
            {error && (
                <div className="cf-banner cf-banner-error" role="alert">
                    {error}
                </div>
            )}

            <div className="cf-field">
                <label htmlFor="signin-code">Sign-in code</label>
                <input
                    id="signin-code"
                    ref={codeRef}
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoCorrect="off"
                    spellCheck={false}
                    pattern="[0-9]{6,10}"
                    required
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                    placeholder="123456"
                    className="cf-input"
                />
            </div>

            <button type="submit" disabled={busy} className="cf-btn cf-btn-emerald cf-btn-full">
                {busy ? 'Checking your code…' : 'Sign in'}
            </button>

            <div className="cf-auth-footer-links">
                <button
                    type="button"
                    onClick={() => sendCode()}
                    disabled={busy || secondsLeft > 0}
                    className="cf-link-btn"
                >
                    {secondsLeft > 0 ? `Resend code in ${secondsLeft}s` : 'Resend code'}
                </button>
                <button type="button" onClick={useDifferentEmail} className="cf-link-btn">
                    Use a different email
                </button>
            </div>
        </form>
    );

    return step === 'code' ? codeStep : emailStep;
}

/** Turn a Supabase auth error into something a customer can act on. */
function describeError(error, stage) {
    const status = error?.status;
    const message = String(error?.message || '').toLowerCase();

    if (status === 429 || message.includes('rate limit') || message.includes('too many')) {
        return 'Too many attempts in a short time. Please wait a few minutes and try again.';
    }
    if (message.includes('expired') || message.includes('invalid') || message.includes('token')) {
        return stage === 'verify'
            ? "That code isn't right, or it has expired. Check the email, or ask for a new code."
            : 'We could not use that address. Please check it and try again.';
    }
    if (message.includes('signups not allowed') || message.includes('signup is disabled')) {
        return 'We could not send a code to that address. Please contact us and we will help.';
    }
    if (message.includes('fetch') || message.includes('network')) {
        return 'We could not reach our sign-in service. Check your connection and try again.';
    }
    return 'Something went wrong while signing you in. Please try again.';
}

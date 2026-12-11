import React, { useEffect, useRef, useState } from 'react';
import BrandLogo from './BrandLogo.jsx';
import { footerFacts } from '../content/footer.js';

/** The four places a customer needs to get to. Nothing else belongs in the nav. */
export const PORTAL_NAV = [
    { id: 'company', label: 'Overview' },
    { id: 'preparation', label: 'File confirmation statement' },
    { id: 'history', label: 'History' },
    { id: 'account', label: 'Account' },
];

/** Who to ask for help, from the facts we actually hold. */
function HelpPanel() {
    const facts = footerFacts();

    return (
        <details className="cf-help">
            <summary className="cf-help-summary">Help</summary>
            <div className="cf-help-panel">
                <p className="cf-help-title">Need a hand?</p>
                {facts.supportEmail ? (
                    <p>
                        <a href={`mailto:${facts.supportEmail}`}>{facts.supportEmail}</a>
                    </p>
                ) : (
                    <p className="cf-muted-text">{facts.contactMarker}</p>
                )}
                {facts.supportHours && <p className="cf-muted-text">Open {facts.supportHours}</p>}
                {facts.responseTime && <p className="cf-muted-text">We aim to reply {facts.responseTime}.</p>}
                <p className="cf-muted-text">
                    <a href="/complaints">Complaints</a> · <a href="/accessibility">Accessibility</a>
                </p>
            </div>
        </details>
    );
}

/**
 * The portal's chrome: brand, navigation, help, sign out, and the mobile drawer.
 * The drawer is a modal: it traps focus while open and closes on Escape.
 */
/** The browser tells us when the connection drops; nothing here guesses. */
function useOnline() {
    const [online, setOnline] = useState(
        typeof navigator === 'undefined' ? true : navigator.onLine !== false
    );

    useEffect(() => {
        const goOnline = () => setOnline(true);
        const goOffline = () => setOnline(false);
        window.addEventListener('online', goOnline);
        window.addEventListener('offline', goOffline);
        return () => {
            window.removeEventListener('online', goOnline);
            window.removeEventListener('offline', goOffline);
        };
    }, []);

    return online;
}

export default function PortalLayout({ view, onNavigate, onSignOut, isMobile, children }) {
    const [menuOpen, setMenuOpen] = useState(false);
    const drawerRef = useRef(null);
    const online = useOnline();

    // Navigating closes the drawer.
    useEffect(() => {
        setMenuOpen(false);
    }, [view]);

    useEffect(() => {
        if (!menuOpen) return undefined;

        const drawer = drawerRef.current;
        const focusable = () =>
            Array.from(drawer?.querySelectorAll('button, a[href]') || []).filter(
                (element) => !element.hasAttribute('disabled')
            );

        focusable()[0]?.focus();

        const onKeyDown = (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                setMenuOpen(false);
                return;
            }
            if (event.key !== 'Tab') return;

            const items = focusable();
            if (items.length === 0) return;

            const first = items[0];
            const last = items[items.length - 1];

            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        };

        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [menuOpen]);

    return (
        <>
            <header className="cf-navbar">
                <div className="cf-nav-inner">
                    <BrandLogo />

                    {!isMobile && (
                        <nav className="cf-nav-links" aria-label="Portal">
                            {PORTAL_NAV.map((item) => (
                                <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => onNavigate(item.id)}
                                    className={`cf-nav-pill ${view === item.id ? 'active' : ''}`}
                                    aria-current={view === item.id ? 'page' : undefined}
                                >
                                    {item.label}
                                </button>
                            ))}
                        </nav>
                    )}

                    <div className="cf-nav-actions">
                        <HelpPanel />
                        <button type="button" onClick={onSignOut} className="cf-btn cf-btn-danger-soft">
                            Sign out
                        </button>

                        {isMobile && (
                            <button
                                type="button"
                                onClick={() => setMenuOpen((open) => !open)}
                                className="cf-btn cf-btn-secondary"
                                aria-label={menuOpen ? 'Close menu' : 'Open menu'}
                                aria-expanded={menuOpen}
                                aria-controls="portal-menu"
                            >
                                {menuOpen ? '✕' : '☰'}
                            </button>
                        )}
                    </div>
                </div>

                {isMobile && menuOpen && (
                    <div
                        className="cf-mobile-drawer"
                        id="portal-menu"
                        ref={drawerRef}
                        role="dialog"
                        aria-modal="true"
                        aria-label="Portal menu"
                    >
                        {PORTAL_NAV.map((item) => (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => onNavigate(item.id)}
                                className={`cf-mobile-nav-item ${view === item.id ? 'active' : ''}`}
                            >
                                {item.label}
                            </button>
                        ))}
                    </div>
                )}
            </header>

            {!online && (
                <div className="cf-banner cf-banner-warning cf-offline-banner" role="status">
                    You are offline. You can keep reading, but filing and payments need a
                    connection.
                </div>
            )}

            <main className="cf-main-container" id="main">
                {children}
            </main>
        </>
    );
}

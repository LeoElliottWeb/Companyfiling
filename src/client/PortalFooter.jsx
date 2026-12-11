import React from 'react';
import { footerFacts } from '../content/footer.js';

/**
 * The portal's copy of the shared footer. Same content as the HTML pages, built from the
 * same footerFacts(), so a fact only has to be filled in once.
 */
export default function PortalFooter() {
    const facts = footerFacts();

    return (
        <footer className="cf-footer">
            <div className="cf-footer-inner">
                <p className="cf-footer-line cf-footer-notgov">{facts.notGov}</p>

                {facts.registered && <p className="cf-footer-line">{facts.registered}</p>}
                {facts.vatNumber && (
                    <p className="cf-footer-line">VAT registration number {facts.vatNumber}</p>
                )}
                {facts.icoNumber && (
                    <p className="cf-footer-line">
                        Registered with the Information Commissioner&rsquo;s Office, reference {facts.icoNumber}
                    </p>
                )}

                <p className="cf-footer-line">
                    Contact:{' '}
                    {facts.supportEmail ? (
                        <a href={`mailto:${facts.supportEmail}`}>{facts.supportEmail}</a>
                    ) : (
                        facts.contactMarker
                    )}
                    {facts.supportPhone ? ` · ${facts.supportPhone}` : ''}
                    {facts.supportHours ? ` · ${facts.supportHours}` : ''}
                    {facts.responseTime ? ` · We aim to reply ${facts.responseTime}.` : ''}
                </p>

                <nav className="cf-footer-nav" aria-label="Legal and contact pages">
                    {facts.links.map((link) => (
                        <a key={link.href} href={link.href}>
                            {link.label}
                        </a>
                    ))}
                    <a href="/info#about">About</a>
                </nav>
            </div>
        </footer>
    );
}

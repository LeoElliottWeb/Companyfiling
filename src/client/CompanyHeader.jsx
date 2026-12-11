import React from 'react';
import { formatAddress, formatStatus } from '../lib/format.js';

export default function CompanyHeader({ company, companyNumber, companyName, isFiled, onFile, price }) {
    return (
        <section className="cf-company-hero">
            <div>
                <div className="cf-pill-badge">
                    <span className="cf-pill-dot" />
                    Company No. {companyNumber} • {formatStatus(company?.company_status || 'active')}
                </div>
                <h1 className="cf-company-title">{companyName}</h1>
                <p className="cf-company-sub">
                    Registered office: {formatAddress(company?.registered_office_address)}{' '}
                    <span className="cf-muted-text">(from the public register)</span>
                </p>
            </div>

            <div className="cf-hero-cta-group">
                {isFiled ? (
                    <span className="cf-status-chip cf-status-green">✓ Statement filed</span>
                ) : (
                    <button type="button" onClick={onFile} className="cf-btn cf-btn-emerald">
                        File confirmation statement (£{price}) →
                    </button>
                )}
            </div>
        </section>
    );
}

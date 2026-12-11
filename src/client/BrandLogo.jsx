import React from 'react';

/** The only logo on every surface. */
export default function BrandLogo({ href = '/info' }) {
    return (
        <a href={href} className="cf-brand">
            <span className="cf-logo-box">
                <svg viewBox="0 0 120 92" width="100%" height="100%" role="img" aria-label="companyfiling.online logo">
                    <defs>
                        <linearGradient id="cf-brand-doc" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor="#0284c7" />
                            <stop offset="100%" stopColor="#14b8a6" />
                        </linearGradient>
                        <linearGradient id="cf-brand-house" x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor="#1e3a8a" />
                            <stop offset="100%" stopColor="#2563eb" />
                        </linearGradient>
                    </defs>
                    <rect x="21" y="14" width="8" height="16" fill="#1d4ed8" />
                    <path d="M8 44L34 19l22 20-4.8 5.2L34 28.5 12.8 49.2z" fill="url(#cf-brand-house)" />
                    <path d="M34 32l12 11v7H34z" fill="#14b8a6" />
                    <path d="M16 40h7.5v30h10V52h13.5v22h-7.5V59.5h-1V77.5H16z" fill="url(#cf-brand-house)" />
                    <path d="M55 18h34l16 16v43.5H61v-7.5h36.5V37H86V25.5H62.5V66H55z" fill="url(#cf-brand-doc)" />
                    <path d="M89 18v16h16z" fill="#14b8a6" />
                    <path d="M45 78l31.5-28.5-6-6 18.5-3-3 18.5-6-6-30.5 29.5z" fill="#1d4ed8" />
                </svg>
            </span>
            <span className="cf-brand-text">
                companyfiling<span>.online</span>
            </span>
        </a>
    );
}

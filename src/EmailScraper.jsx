import React, { useState } from 'react';

export default function EmailScraper() {
    const [inputList, setInputList] = useState('');
    const [results, setResults] = useState([]);
    const [loading, setLoading] = useState(false);
    const [progress, setProgress] = useState({ current: 0, total: 0 });

    const handleScrape = async (e) => {
        e.preventDefault();
        const lines = inputList
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean);

        if (lines.length === 0) return;

        setLoading(true);
        setResults([]);
        setProgress({ current: 0, total: lines.length });

        for (let i = 0; i < lines.length; i++) {
            const entry = lines[i];
            const [queryPart, urlPart] = entry.split(',').map((s) => s.trim());

            try {
                const response = await fetch('/api/scrape-email', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        query: queryPart,
                        websiteUrl: urlPart || '',
                    }),
                });

                const data = await response.json();
                setResults((prev) => [
                    ...prev,
                    {
                        input: queryPart,
                        companyName: data.companyName || queryPart,
                        companyNumber: data.companyNumber || '-',
                        website: data.website || 'Not found',
                        emails: data.emails || [],
                        note: data.message || data.error || '',
                    },
                ]);
            } catch (err) {
                setResults((prev) => [
                    ...prev,
                    {
                        input: queryPart,
                        companyName: queryPart,
                        companyNumber: '-',
                        website: 'Error',
                        emails: [],
                        note: err.message,
                    },
                ]);
            }

            setProgress({ current: i + 1, total: lines.length });
        }

        setLoading(false);
    };

    const downloadCsv = () => {
        const headers = ['Input', 'Company Name', 'Company Number', 'Website', 'Emails'];
        const rows = results.map((r) => [
            `"${r.input.replace(/"/g, '""')}"`,
            `"${r.companyName.replace(/"/g, '""')}"`,
            `"${r.companyNumber}"`,
            `"${r.website}"`,
            `"${r.emails.join('; ')}"`,
        ]);

        const csvContent =
            'data:text/csv;charset=utf-8,' +
            [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');

        const link = document.createElement('a');
        link.setAttribute('href', encodeURI(csvContent));
        link.setAttribute('download', 'uk-company-emails.csv');
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    return (
        <div style={{ maxWidth: '1000px', margin: '40px auto', padding: '0 20px', fontFamily: 'system-ui, sans-serif' }}>
            <h1 style={{ marginBottom: '8px' }}>UK Company Email Scraper</h1>
            <p style={{ color: '#475569', marginTop: 0 }}>
                Paste UK company names or Companies House numbers (one per line). Optionally add a comma and website domain (e.g.{' '}
                <code>NOIRSOFT LTD, noirsoft.net</code>).
            </p>

            <form onSubmit={handleScrape} style={{ marginBottom: '24px' }}>
                <textarea
                    rows={7}
                    value={inputList}
                    onChange={(e) => setInputList(e.target.value)}
                    placeholder={'NOIRSOFT LTD\n00445790\nAcme Engineering Ltd, acme-eng.co.uk'}
                    style={{
                        width: '100%',
                        padding: '12px',
                        fontSize: '14px',
                        borderRadius: '8px',
                        border: '1px solid #cbd5e1',
                        boxSizing: 'border-box',
                        marginBottom: '12px',
                        fontFamily: 'monospace',
                    }}
                />

                <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                    <button
                        type="submit"
                        disabled={loading}
                        style={{
                            padding: '10px 22px',
                            backgroundColor: loading ? '#64748b' : '#0f172a',
                            color: '#ffffff',
                            border: 'none',
                            borderRadius: '6px',
                            cursor: loading ? 'not-allowed' : 'pointer',
                            fontWeight: 600,
                        }}
                    >
                        {loading ? `Scraping (${progress.current}/${progress.total})...` : 'Find Company Emails'}
                    </button>

                    {results.length > 0 && (
                        <button
                            type="button"
                            onClick={downloadCsv}
                            style={{
                                padding: '10px 22px',
                                backgroundColor: '#16a34a',
                                color: '#ffffff',
                                border: 'none',
                                borderRadius: '6px',
                                cursor: 'pointer',
                                fontWeight: 600,
                            }}
                        >
                            Export CSV ({results.filter((r) => r.emails.length > 0).length} with emails)
                        </button>
                    )}
                </div>
            </form>

            {results.length > 0 && (
                <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
                        <thead>
                            <tr style={{ backgroundColor: '#f1f5f9', textAlign: 'left' }}>
                                <th style={{ padding: '12px', borderBottom: '2px solid #cbd5e1' }}>Company Name</th>
                                <th style={{ padding: '12px', borderBottom: '2px solid #cbd5e1' }}>CRN</th>
                                <th style={{ padding: '12px', borderBottom: '2px solid #cbd5e1' }}>Website</th>
                                <th style={{ padding: '12px', borderBottom: '2px solid #cbd5e1' }}>Extracted Emails</th>
                            </tr>
                        </thead>
                        <tbody>
                            {results.map((row, idx) => (
                                <tr key={idx} style={{ borderBottom: '1px solid #e2e8f0' }}>
                                    <td style={{ padding: '12px', fontWeight: 600 }}>{row.companyName}</td>
                                    <td style={{ padding: '12px', fontFamily: 'monospace' }}>{row.companyNumber}</td>
                                    <td style={{ padding: '12px' }}>
                                        {row.website.startsWith('http') ? (
                                            <a href={row.website} target="_blank" rel="noreferrer" style={{ color: '#2563eb' }}>
                                                {row.website}
                                            </a>
                                        ) : (
                                            <span style={{ color: '#94a3b8' }}>{row.website}</span>
                                        )}
                                    </td>
                                    <td style={{ padding: '12px' }}>
                                        {row.emails.length > 0 ? (
                                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                                {row.emails.map((email) => (
                                                    <span
                                                        key={email}
                                                        style={{
                                                            backgroundColor: '#ecfdf5',
                                                            color: '#065f46',
                                                            border: '1px solid #a7f3d0',
                                                            padding: '2px 8px',
                                                            borderRadius: '4px',
                                                            fontFamily: 'monospace',
                                                        }}
                                                    >
                                                        {email}
                                                    </span>
                                                ))}
                                            </div>
                                        ) : (
                                            <span style={{ color: '#94a3b8' }}>{row.note || 'No public email found'}</span>
                                        )}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    );
}
import React, { useState, useRef } from 'react';

export default function EmailScraper() {
    const [input, setInput] = useState('');
    const [results, setResults] = useState([]);
    const [loading, setLoading] = useState(false);

    // Supabase table scan state
    const [dbLoading, setDbLoading] = useState(false);
    const [saveToDb, setSaveToDb] = useState(true);
    const [onlyMissing, setOnlyMissing] = useState(true);
    const [batchLimit, setBatchLimit] = useState(50);
    const [stats, setStats] = useState({
        totalInTable: 0,
        processed: 0,
        companiesWithEmails: 0,
        totalEmailsFound: 0,
    });
    const stopRef = useRef(false);

    // 1. Scan companies directly from Supabase `companies` table
    async function scrapeFromSupabase() {
        stopRef.current = false;
        setDbLoading(true);
        setResults([]);

        let offset = 0;
        const pageSize = 100;
        let totalInTable = 0;
        let processed = 0;
        let companiesWithEmails = 0;
        let totalEmailsFound = 0;

        try {
            while (!stopRef.current) {
                const remaining = batchLimit > 0 ? batchLimit - processed : pageSize;
                if (batchLimit > 0 && remaining <= 0) break;

                const fetchCount = Math.min(pageSize, remaining);
                const listRes = await fetch(
                    `/api/scrape-email?offset=${offset}&limit=${fetchCount}&onlyMissing=${onlyMissing}`
                );
                const listData = await listRes.json();
                if (!listRes.ok) throw new Error(listData.error || 'Failed to read companies table');

                const companies = listData.companies || [];
                totalInTable = listData.totalCount || 0;
                if (companies.length === 0) break;

                // Process 3 companies at a time
                const concurrency = 3;
                for (let i = 0; i < companies.length; i += concurrency) {
                    if (stopRef.current) break;

                    const chunk = companies.slice(i, i + concurrency);
                    const chunkResults = await Promise.all(
                        chunk.map(async (c) => {
                            try {
                                const res = await fetch('/api/scrape-email', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({
                                        companyId: c.id,
                                        companyName: c.company_name,
                                        companyNumber: c.company_number,
                                        saveToDb,
                                    }),
                                });
                                return await res.json();
                            } catch {
                                return {
                                    companyName: c.company_name,
                                    companyNumber: c.company_number,
                                    website: null,
                                    emails: [],
                                };
                            }
                        })
                    );

                    for (const item of chunkResults) {
                        processed += 1;
                        const count = item.emails?.length || 0;
                        if (count > 0) {
                            companiesWithEmails += 1;
                            totalEmailsFound += count;
                        }
                    }

                    setResults((prev) => [...prev, ...chunkResults]);
                    setStats({ totalInTable, processed, companiesWithEmails, totalEmailsFound });
                }

                if (!onlyMissing || !saveToDb) {
                    offset += companies.length;
                }
            }
        } catch (err) {
            alert(err.message);
        } finally {
            setDbLoading(false);
        }
    }

    // 2. Manual textarea scraper
    async function handleManualScrape() {
        const lines = input
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean);
        if (lines.length === 0) return;

        setLoading(true);
        setResults([]);
        let processed = 0;
        let companiesWithEmails = 0;
        let totalEmailsFound = 0;

        for (const line of lines) {
            const [queryPart, websitePart] = line.split(',').map((s) => s.trim());
            try {
                const res = await fetch('/api/scrape-email', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        query: queryPart,
                        websiteUrl: websitePart || undefined,
                    }),
                });
                const data = await res.json();
                processed += 1;
                const count = data.emails?.length || 0;
                if (count > 0) {
                    companiesWithEmails += 1;
                    totalEmailsFound += count;
                }
                setResults((prev) => [...prev, data]);
                setStats({
                    totalInTable: lines.length,
                    processed,
                    companiesWithEmails,
                    totalEmailsFound,
                });
            } catch {
                processed += 1;
                setResults((prev) => [
                    ...prev,
                    { companyName: queryPart, companyNumber: null, website: null, emails: [] },
                ]);
            }
        }
        setLoading(false);
    }

    // 3. Export CSV
    function exportCsv() {
        const rows = [
            ['Company Name', 'CRN', 'Website', 'Extracted Emails'],
            ...results.map((r) => [
                `"${(r.companyName || '').replace(/"/g, '""')}"`,
                `"${(r.companyNumber || '').replace(/"/g, '""')}"`,
                `"${(r.website || '').replace(/"/g, '""')}"`,
                `"${(r.emails || []).join('; ').replace(/"/g, '""')}"`,
            ]),
        ];
        const csv = rows.map((r) => r.join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'company-emails.csv';
        a.click();
        URL.revokeObjectURL(url);
    }

    const withEmailsCount = results.filter((r) => r.emails && r.emails.length > 0).length;

    return (
        <div style={{ maxWidth: '1000px', margin: '40px auto', padding: '0 20px', fontFamily: 'system-ui, sans-serif' }}>
            <h1>UK Company Email Scraper</h1>

            {/* Supabase Table Scanner */}
            <div style={{ margin: '20px 0', padding: '16px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '8px' }}>
                <h2 style={{ marginTop: 0, fontSize: '18px' }}>Scan Supabase `companies` Table</h2>
                <div style={{ display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <label>
                        Companies to scan (0 = All):{' '}
                        <input  
                            type="number"
                            min="0"
                            value={batchLimit}
                            onChange={(e) => setBatchLimit(Number(e.target.value))}
                            style={{ width: '80px', padding: '4px 8px' }}
                        />
                    </label>

                    <label>
                        <input
                            type="checkbox"
                            checked={onlyMissing}
                            onChange={(e) => setOnlyMissing(e.target.checked)}
                        />{' '}
                        Only companies without an email
                    </label>

                    <label>
                        <input
                            type="checkbox"
                            checked={saveToDb}
                            onChange={(e) => setSaveToDb(e.target.checked)}
                        />{' '}
                        Save found emails to Supabase
                    </label>

                    {!dbLoading ? (
                        <button
                            onClick={scrapeFromSupabase}
                            disabled={loading}
                            style={{
                                padding: '10px 16px',
                                background: '#0f172a',
                                color: '#fff',
                                border: 'none',
                                borderRadius: '6px',
                                cursor: 'pointer',
                                fontWeight: 'bold',
                            }}
                        >
                            Scan Companies Table
                        </button>
                    ) : (
                        <button
                            onClick={() => {
                                stopRef.current = true;
                            }}
                            style={{
                                padding: '10px 16px',
                                background: '#dc2626',
                                color: '#fff',
                                border: 'none',
                                borderRadius: '6px',
                                cursor: 'pointer',
                                fontWeight: 'bold',
                            }}
                        >
                            Stop Scan
                        </button>
                    )}
                </div>

                {stats.processed > 0 && (
                    <div
                        style={{
                            marginTop: '14px',
                            padding: '10px 14px',
                            background: '#ecfdf5',
                            border: '1px solid #6ee7b7',
                            borderRadius: '6px',
                            fontWeight: 'bold',
                            color: '#065f46',
                        }}
                    >
                        Scanned: {stats.processed} / {stats.totalInTable} &nbsp;|&nbsp;
                        Companies with emails: {stats.companiesWithEmails} &nbsp;|&nbsp;
                        Total emails found: {stats.totalEmailsFound}
                    </div>
                )}
            </div>

            {/* Manual Input Section */}
            <p style={{ color: '#475569' }}>
                Or paste UK company names / Companies House numbers manually (one per line). Optionally add a comma and website domain.
            </p>
            <textarea
                rows={5}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="BROONS LIMITED"
                style={{ width: '100%', padding: '12px', borderRadius: '6px', border: '1px solid #cbd5e1', fontFamily: 'monospace' }}
            />

            <div style={{ margin: '12px 0 24px', display: 'flex', gap: '12px' }}>
                <button
                    onClick={handleManualScrape}
                    disabled={loading || dbLoading}
                    style={{
                        padding: '10px 16px',
                        background: '#0f172a',
                        color: '#fff',
                        border: 'none',
                        borderRadius: '6px',
                        cursor: 'pointer',
                        fontWeight: 'bold',
                    }}
                >
                    {loading ? 'Searching...' : 'Find Company Emails'}
                </button>

                {results.length > 0 && (
                    <button
                        onClick={exportCsv}
                        style={{
                            padding: '10px 16px',
                            background: '#16a34a',
                            color: '#fff',
                            border: 'none',
                            borderRadius: '6px',
                            cursor: 'pointer',
                            fontWeight: 'bold',
                        }}
                    >
                        Export CSV ({withEmailsCount} with emails)
                    </button>
                )}
            </div>

            {/* Results Table */}
            {results.length > 0 && (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
                    <thead>
                        <tr style={{ background: '#f1f5f9', textAlign: 'left' }}>
                            <th style={{ padding: '10px', borderBottom: '1px solid #e2e8f0' }}>Company Name</th>
                            <th style={{ padding: '10px', borderBottom: '1px solid #e2e8f0' }}>CRN</th>
                            <th style={{ padding: '10px', borderBottom: '1px solid #e2e8f0' }}>Website</th>
                            <th style={{ padding: '10px', borderBottom: '1px solid #e2e8f0' }}>Extracted Emails</th>
                        </tr>
                    </thead>
                    <tbody>
                        {results.map((r, idx) => (
                            <tr key={idx} style={{ borderBottom: '1px solid #e2e8f0' }}>
                                <td style={{ padding: '10px', fontWeight: '500' }}>{r.companyName || '-'}</td>
                                <td style={{ padding: '10px' }}>{r.companyNumber || '-'}</td>
                                <td style={{ padding: '10px' }}>
                                    {r.website ? (
                                        <a href={r.website} target="_blank" rel="noreferrer">
                                            {r.website}
                                        </a>
                                    ) : (
                                        '-'
                                    )}
                                </td>
                                <td style={{ padding: '10px' }}>
                                    {r.emails && r.emails.length > 0 ? (
                                        r.emails.map((email) => (
                                            <span
                                                key={email}
                                                style={{
                                                    display: 'inline-block',
                                                    background: '#ecfdf5',
                                                    color: '#047857',
                                                    border: '1px solid #a7f3d0',
                                                    padding: '2px 8px',
                                                    borderRadius: '4px',
                                                    marginRight: '6px',
                                                    marginBottom: '4px',
                                                    fontFamily: 'monospace',
                                                }}
                                            >
                                                {email}
                                            </span>
                                        ))
                                    ) : (
                                        <span style={{ color: '#94a3b8' }}>None found</span>
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </div>
    );
}
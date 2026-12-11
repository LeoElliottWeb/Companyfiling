import React, { useState, useEffect, useRef } from 'react';
import homeGif from './home.gif';
import SignIn from './client/SignIn.jsx';
import { supabase } from './lib/supabaseClient.js';

// Nothing in this file holds a key or a password. Admin data goes through
// /api/admin-rest, which decides access from the signed-in email and a server-side
// ADMIN_EMAILS list. The call sites below still build `${SUPABASE_URL}/rest/v1/<table>`
// URLs; the proxy accepts that shape and strips the `rest/v1/` prefix.
const ADMIN_API = '/api/admin-rest';
const SUPABASE_URL = ADMIN_API;

// Supabase table and column configuration
const COMPANIES_TABLE = 'companies';
const COMPANY_EMAIL_COLUMN = 'email';

// Explicit columns to avoid heavy `select=*` payloads on 5.2M+ rows
const COMPANY_SELECT_COLUMNS = [
    'id',
    'company_name',
    'company_number',
    'first_name',
    'last_name',
    COMPANY_EMAIL_COLUMN,
    'next_confirmation_statement',
].join(',');

// Safety caps for browser CSV exports & full-list syncs
const MAX_EXPORT_ROWS = 50000;
const MAX_SYNC_ROWS = 50000;

// Uses the Vite proxy locally and the /api/ch rewrite on the live site. The Companies
// House key stays on the server.
const CH_API_BASE = '/api/ch';

/**
 * The one-time-code form is shared with the customer portal, whose styles live inside
 * ClientApp's inline stylesheet. The admin screen carries the subset it needs until
 * Phase 5 moves everything into one stylesheet.
 */
function SignInStyles() {
    return (
        <style>{`
            .cf-admin-signin .cf-auth-body { display: flex; flex-direction: column; gap: 14px; }
            .cf-admin-signin .cf-auth-title { font-size: 20px; margin: 0; color: #0f172a; }
            .cf-admin-signin .cf-auth-subtitle { margin: 0; font-size: 14px; color: #475569; line-height: 1.6; }
            .cf-admin-signin .cf-field { display: flex; flex-direction: column; gap: 6px; }
            .cf-admin-signin .cf-field label { font-size: 13px; font-weight: 600; color: #334155; }
            .cf-admin-signin .cf-input { width: 100%; padding: 10px 12px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 15px; box-sizing: border-box; }
            .cf-admin-signin .cf-btn { padding: 11px 16px; border-radius: 8px; border: none; font-weight: 600; cursor: pointer; font-size: 15px; }
            .cf-admin-signin .cf-btn-emerald { background: #059669; color: #fff; }
            .cf-admin-signin .cf-btn-full { width: 100%; }
            .cf-admin-signin .cf-banner { padding: 10px 12px; border-radius: 8px; font-size: 13px; border: 1px solid; }
            .cf-admin-signin .cf-banner-error { background: #fef2f2; border-color: #fecaca; color: #991b1b; }
            .cf-admin-signin .cf-banner-success { background: #ecfdf5; border-color: #a7f3d0; color: #065f46; }
            .cf-admin-signin .cf-link-btn { background: none; border: none; color: #2563eb; font-size: 13px; cursor: pointer; text-decoration: underline; padding: 0; }
            .cf-admin-signin .cf-auth-footer-links { display: flex; gap: 16px; justify-content: space-between; flex-wrap: wrap; }
            .cf-admin-signin .cf-locked-meta { display: flex; gap: 20px; font-size: 13px; }
            .cf-admin-signin .cf-meta-label { color: #64748b; display: block; }
            .cf-admin-signin .cf-meta-val { color: #0f172a; font-weight: 600; }
        `}</style>
    );
}

export default function AdminApp() {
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

    // Admin session. Access is decided by the API, not by a flag in this component: an
    // account that is not on ADMIN_EMAILS is refused on every request, whatever the
    // browser state says.
    const [adminSession, setAdminSession] = useState(null);
    const [sessionChecked, setSessionChecked] = useState(false);
    const [authError, setAuthError] = useState(null);
    const isAuthenticated = Boolean(adminSession);

    // ─── Supabase owns sign-in; this only mirrors the session ───
    useEffect(() => {
        if (!supabase) {
            setSessionChecked(true);
            return undefined;
        }

        let active = true;
        supabase.auth.getSession().then(({ data }) => {
            if (!active) return;
            setAdminSession(data?.session ?? null);
            setSessionChecked(true);
        });

        const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
            setAdminSession(nextSession ?? null);
            setSessionChecked(true);
        });

        return () => {
            active = false;
            listener?.subscription?.unsubscribe();
        };
    }, []);

    // ─── Ask the server whether this account may use the admin area ───
    // The answer comes from ADMIN_EMAILS on the server; this component cannot grant it.
    useEffect(() => {
        if (!adminSession) return undefined;

        let active = true;
        (async () => {
            try {
                const res = await fetch(ADMIN_API, {
                    headers: { Authorization: `Bearer ${adminSession.access_token}` },
                });
                if (res.ok) {
                    if (active) setAuthError(null);
                    return;
                }

                const body = await res.json().catch(() => ({}));
                if (!active) return;
                setAuthError(
                    body?.error?.message || 'This account does not have access to the admin area.'
                );
                await supabase?.auth.signOut();
            } catch (err) {
                console.error('[Admin access check error]', err);
                if (active) setAuthError('We could not check your access. Please try again.');
            }
        })();

        return () => {
            active = false;
        };
    }, [adminSession]);

    // Financial stats state (calculated live from `transactions` table)
    const [stats, setStats] = useState({
        total_taken: 0,
        total_transactions: 0,
        total_cost: 0,
        total_profit: 0,
    });
    const [statsLoading, setStatsLoading] = useState(false);

    // Search state
    const [query, setQuery] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [company, setCompany] = useState(null);
    const [hasSearched, setHasSearched] = useState(false);

    // Views: 'search' | 'companies' | 'dueSoon' | 'charges' | 'costs'
    const [view, setView] = useState('search');
    const [selectedCompany, setSelectedCompany] = useState(null);

    // Supabase companies state (with cursor stack for instant pagination without offset errors)
    const [supabaseCompanies, setSupabaseCompanies] = useState([]);
    const [page, setPage] = useState(1);
    const [pageCursors, setPageCursors] = useState([null]);
    const [hasMorePages, setHasMorePages] = useState(false);
    const [plannedCount, setPlannedCount] = useState(null);
    const itemsPerPage = 100;

    // Director & confirmation date enrichment state (triggered manually via Sync Directors)
    const [syncingDirectors, setSyncingDirectors] = useState(false);
    const [directorSyncProgress, setDirectorSyncProgress] = useState('');
    const directorSyncRunIdRef = useRef(0);

    // CSV Export state
    const [exporting, setExporting] = useState(false);
    const [exportMessage, setExportMessage] = useState(null);

    // Manage Charges state (from `charges` table)
    const [charges, setCharges] = useState([]);
    const [chargesLoading, setChargesLoading] = useState(false);
    const [chargesError, setChargesError] = useState(null);
    const [chargesSuccess, setChargesSuccess] = useState(null);
    const [newChargeDesc, setNewChargeDesc] = useState('');
    const [newChargeFee, setNewChargeFee] = useState('');
    const [chargeSaving, setChargeSaving] = useState(false);
    const [editingChargeId, setEditingChargeId] = useState(null);
    const [editChargeDesc, setEditChargeDesc] = useState('');
    const [editChargeFee, setEditChargeFee] = useState('');

    // Manage Costs state (from `cost` table)
    const [costs, setCosts] = useState([]);
    const [costsLoading, setCostsLoading] = useState(false);
    const [costsError, setCostsError] = useState(null);
    const [costsSuccess, setCostsSuccess] = useState(null);
    const [newCostDesc, setNewCostDesc] = useState('');
    const [newCostCharge, setNewCostCharge] = useState('');
    const [costSaving, setCostSaving] = useState(false);
    const [editingCostId, setEditingCostId] = useState(null);
    const [editCostDesc, setEditCostDesc] = useState('');
    const [editCostCharge, setEditCostCharge] = useState('');

    // Every admin request carries the signed-in user's access token. The proxy turns
    // that into an allowlist decision, so no key is present in the bundle.
    const supabaseHeaders = {
        Authorization: `Bearer ${adminSession?.access_token || ''}`,
        'Content-Type': 'application/json',
    };

    // ─── Helper: Normalize UK company number to 8-character Companies House format ───
    const normalizeCompanyNumber = (rawNum) => {
        if (!rawNum) return '';
        const cleaned = String(rawNum).trim().toUpperCase();
        if (/^\d+$/.test(cleaned) && cleaned.length < 8) {
            return cleaned.padStart(8, '0');
        }
        return cleaned;
    };

    // ─── Helper: Normalize ISO date string (YYYY-MM-DD) for Postgres `date` column ───
    const normalizeIsoDateOnly = (rawDate) => {
        if (!rawDate) return null;
        const str = String(rawDate).trim();
        const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
        return match ? match[1] : str;
    };

    // ─── Helper: Title-case a name segment cleanly ───
    const toTitleCaseName = (str) => {
        if (!str) return '';
        return str
            .trim()
            .toLowerCase()
            .replace(/(^|[\s-'])([a-z])/g, (_, sep, char) => sep + char.toUpperCase());
    };

    // ─── Helper: Parse Companies House officer name into { first_name, last_name } ───
    const parseOfficerFirstAndLastName = (rawName) => {
        if (!rawName || typeof rawName !== 'string') {
            return { first_name: '', last_name: '' };
        }

        const cleaned = rawName.trim();
        if (cleaned.includes(',')) {
            const [surnamePart, ...givenParts] = cleaned.split(',');
            const givenTokens = givenParts.join(' ').trim().split(/\s+/).filter(Boolean);
            const firstName = toTitleCaseName(givenTokens[0] || '');
            const lastName = toTitleCaseName(surnamePart || '');
            return { first_name: firstName, last_name: lastName };
        }

        const tokens = cleaned.split(/\s+/).filter(Boolean);
        if (tokens.length === 1) {
            return { first_name: toTitleCaseName(tokens[0]), last_name: '' };
        }
        return {
            first_name: toTitleCaseName(tokens[0]),
            last_name: toTitleCaseName(tokens[tokens.length - 1]),
        };
    };

    // ─── Helper: Fetch JSON from Companies House with cache disabled & 429 retry ───
    const fetchCHJson = async (url, headers, attempt = 0) => {
        const res = await fetch(url, {
            method: 'GET',
            headers,
            cache: 'no-store',
        });

        if (res.status === 429 && attempt < 2) {
            await new Promise((resolve) => setTimeout(resolve, 2500 * (attempt + 1)));
            return fetchCHJson(url, headers, attempt + 1);
        }

        if (!res.ok) {
            return { ok: false, status: res.status, data: null };
        }

        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) {
            return { ok: false, status: res.status, data: null };
        }

        const data = await res.json();
        return { ok: true, status: res.status, data };
    };

    // ─── Fetch latest confirmation statement due date & active director from Companies House ───
    const fetchLatestCompanyAndDirectorFromCH = async (row) => {
        const normalizedNum = normalizeCompanyNumber(row?.company_number);
        if (!normalizedNum) return null;

        // The proxy adds the Companies House key server-side.
        const headers = { Accept: 'application/json' };

        const encodedNum = encodeURIComponent(normalizedNum);
        const needsDirectorName =
            !row.first_name ||
            !String(row.first_name).trim() ||
            !row.last_name ||
            !String(row.last_name).trim();

        const [companyResult, officersResult] = await Promise.all([
            fetchCHJson(`${CH_API_BASE}/company/${encodedNum}`, headers),
            needsDirectorName
                ? fetchCHJson(`${CH_API_BASE}/company/${encodedNum}/officers`, headers)
                : Promise.resolve({ ok: false, status: 204, data: null }),
        ]);

        let parsedDirector = { first_name: '', last_name: '' };
        if (officersResult.ok && officersResult.data) {
            const items = Array.isArray(officersResult.data.items) ? officersResult.data.items : [];
            const activeDirector =
                items.find(
                    (officer) =>
                        !officer.resigned_on &&
                        (officer.officer_role || '').toLowerCase().includes('director')
                ) || items.find((officer) => !officer.resigned_on && officer.name);

            if (activeDirector && activeDirector.name) {
                parsedDirector = parseOfficerFirstAndLastName(activeDirector.name);
            }
        }

        let nextConfirmationStatement = null;
        if (companyResult.ok && companyResult.data) {
            const cs = companyResult.data.confirmation_statement;
            if (cs && typeof cs === 'object') {
                nextConfirmationStatement = normalizeIsoDateOnly(cs.next_due || cs.next_made_up_to || null);
            }
        }

        if (!parsedDirector.first_name && !parsedDirector.last_name && !nextConfirmationStatement) {
            return null;
        }

        return {
            first_name: parsedDirector.first_name,
            last_name: parsedDirector.last_name,
            next_confirmation_statement: nextConfirmationStatement,
        };
    };

    // ─── Update `companies` row in Supabase & verify persisted values ───
    const updateCompanyDirectorInSupabase = async (companyRow, updates) => {
        const payload = {};
        if (updates.first_name !== undefined && updates.first_name !== '') {
            payload.first_name = updates.first_name;
        }
        if (updates.last_name !== undefined && updates.last_name !== '') {
            payload.last_name = updates.last_name;
        }
        if (updates.next_confirmation_statement) {
            payload.next_confirmation_statement = normalizeIsoDateOnly(updates.next_confirmation_statement);
        }

        if (Object.keys(payload).length === 0) return null;

        const candidateFilters = [];
        if (companyRow.id !== undefined && companyRow.id !== null) {
            candidateFilters.push(`id=eq.${encodeURIComponent(companyRow.id)}`);
        }
        if (companyRow.company_number) {
            const rawNum = String(companyRow.company_number).trim();
            const paddedNum = normalizeCompanyNumber(rawNum);
            candidateFilters.push(`company_number=eq.${encodeURIComponent(rawNum)}`);
            if (paddedNum && paddedNum !== rawNum) {
                candidateFilters.push(`company_number=eq.${encodeURIComponent(paddedNum)}`);
            }
        }

        for (const filter of candidateFilters) {
            const res = await fetch(`${SUPABASE_URL}/rest/v1/${COMPANIES_TABLE}?${filter}`, {
                method: 'PATCH',
                headers: {
                    ...supabaseHeaders,
                    Prefer: 'return=representation',
                },
                body: JSON.stringify(payload),
            });

            if (!res.ok) {
                const errText = await res.text();
                throw new Error(`Supabase PATCH failed (HTTP ${res.status}): ${errText}`);
            }

            const updated = await res.json();
            if (Array.isArray(updated) && updated.length > 0) {
                const savedRow = updated[0];
                if (
                    payload.next_confirmation_statement &&
                    normalizeIsoDateOnly(savedRow.next_confirmation_statement) !==
                    payload.next_confirmation_statement
                ) {
                    throw new Error(
                        `Database returned "${savedRow.next_confirmation_statement}" instead of "${payload.next_confirmation_statement}" (check triggers or column type on next_confirmation_statement).`
                    );
                }
                return savedRow;
            }
        }

        throw new Error(
            `0 rows updated for company ${companyRow.company_number} (id=${companyRow.id}). Verify RLS UPDATE policy & column permissions on public.companies.`
        );
    };

    // ─── Helper: Stop an in-progress full-list sync cleanly ───
    const handleStopDirectorSync = () => {
        directorSyncRunIdRef.current += 1;
        setSyncingDirectors(false);
        setDirectorSyncProgress((prev) =>
            prev ? `${prev} (Stopped by user — completed rows remain saved in DB)` : 'Sync stopped.'
        );
    };

    // ─── Sync latest confirmation due dates & missing director names across the FULL list ───
    const enrichDueSoonDirectors = async () => {
        const runId = ++directorSyncRunIdRef.current;
        setError(null);
        setSyncingDirectors(true);
        setDirectorSyncProgress('Loading full list from Supabase to sync live confirmation dates & directors...');

        const batchSize = 100;
        const concurrency = 2;
        const seenIds = new Set();

        let cursor = null;
        let totalProcessed = 0;
        let updatedCount = 0;
        let checkedCount = 0;
        let savedToDbCount = 0;
        let firstDbError = '';

        try {
            while (totalProcessed < MAX_SYNC_ROWS) {
                if (directorSyncRunIdRef.current !== runId) return;

                const remaining = MAX_SYNC_ROWS - totalProcessed;
                const fetchLimit = Math.min(batchSize, remaining);
                const url = buildCompaniesCursorUrl(true, fetchLimit, cursor);

                const res = await fetch(url, {
                    method: 'GET',
                    headers: supabaseHeaders,
                });

                if (!res.ok) {
                    const errText = await res.text();
                    throw new Error(`Supabase fetch failed during sync (${res.status}): ${errText}`);
                }

                const batch = await res.json();
                if (!Array.isArray(batch) || batch.length === 0) {
                    break;
                }

                // Advance cursor using the raw batch's last row so we never re-fetch or miss rows
                const lastRow = batch[batch.length - 1];
                cursor = {
                    id: lastRow.id,
                    next_confirmation_statement: lastRow.next_confirmation_statement,
                };

                const targets = batch.filter((row) => {
                    if (!row.company_number) return false;
                    const key = row.id ?? row.company_number;
                    if (seenIds.has(key)) return false;
                    seenIds.add(key);
                    return true;
                });

                for (let i = 0; i < targets.length; i += concurrency) {
                    if (directorSyncRunIdRef.current !== runId) return;

                    const chunk = targets.slice(i, i + concurrency);
                    await Promise.all(
                        chunk.map(async (row) => {
                            try {
                                const fetched = await fetchLatestCompanyAndDirectorFromCH(row);
                                if (fetched) {
                                    if (directorSyncRunIdRef.current !== runId) return;

                                    checkedCount += 1;

                                    const nextFirstName =
                                        (row.first_name && String(row.first_name).trim()) ||
                                        fetched.first_name ||
                                        '';
                                    const nextLastName =
                                        (row.last_name && String(row.last_name).trim()) ||
                                        fetched.last_name ||
                                        '';
                                    const currentDueDate = normalizeIsoDateOnly(row.next_confirmation_statement);
                                    const nextDueDate =
                                        fetched.next_confirmation_statement || currentDueDate || null;

                                    const hasNewData =
                                        nextFirstName !== (row.first_name || '') ||
                                        nextLastName !== (row.last_name || '') ||
                                        nextDueDate !== currentDueDate;

                                    if (hasNewData) {
                                        updatedCount += 1;
                                        const rowKey = row.id ?? row.company_number;

                                        // Update visible table rows immediately if this company is on the current page
                                        setSupabaseCompanies((prev) =>
                                            prev.map((item) =>
                                                (item.id ?? item.company_number) === rowKey
                                                    ? {
                                                        ...item,
                                                        first_name: nextFirstName,
                                                        last_name: nextLastName,
                                                        next_confirmation_statement: nextDueDate,
                                                    }
                                                    : item
                                            )
                                        );

                                        setSelectedCompany((prev) =>
                                            prev && (prev.id ?? prev.company_number) === rowKey
                                                ? {
                                                    ...prev,
                                                    first_name: nextFirstName,
                                                    last_name: nextLastName,
                                                    next_confirmation_statement: nextDueDate,
                                                }
                                                : prev
                                        );

                                        try {
                                            const savedRow = await updateCompanyDirectorInSupabase(row, {
                                                first_name: nextFirstName,
                                                last_name: nextLastName,
                                                next_confirmation_statement: nextDueDate,
                                            });
                                            if (savedRow) {
                                                savedToDbCount += 1;
                                            }
                                        } catch (dbErr) {
                                            if (!firstDbError) {
                                                firstDbError = dbErr.message || 'Unknown DB error';
                                                setError(`Database update failed: ${firstDbError}`);
                                            }
                                            console.error(`[Supabase Sync Save Error] ${row.company_number}:`, dbErr);
                                        }
                                    }
                                }
                            } catch (err) {
                                console.warn(`[Companies House Sync Warning] ${row.company_number}:`, err);
                            } finally {
                                totalProcessed += 1;
                                if (directorSyncRunIdRef.current === runId) {
                                    const totalHint = plannedCount
                                        ? ` of ~${plannedCount.toLocaleString('en-GB')}`
                                        : '';
                                    setDirectorSyncProgress(
                                        `Syncing full list (${totalProcessed.toLocaleString('en-GB')}${totalHint} processed, ${updatedCount.toLocaleString('en-GB')} updated, ${savedToDbCount.toLocaleString('en-GB')} saved to DB)...`
                                    );
                                }
                            }
                        })
                    );

                    if (i + concurrency < targets.length) {
                        await new Promise((resolve) => setTimeout(resolve, 500));
                    }
                }

                if (batch.length < fetchLimit) {
                    break;
                }
            }

            if (directorSyncRunIdRef.current === runId) {
                setSyncingDirectors(false);
                if (updatedCount > 0) {
                    const dbNote = firstDbError
                        ? ` — DB save failed: ${firstDbError}`
                        : ` and saved ${savedToDbCount.toLocaleString('en-GB')} to the companies table.`;
                    setDirectorSyncProgress(
                        `Full list sync complete: checked ${totalProcessed.toLocaleString('en-GB')} companies, updated ${updatedCount.toLocaleString('en-GB')}${dbNote}`
                    );
                } else if (checkedCount > 0) {
                    setDirectorSyncProgress(
                        `Full list sync complete: checked ${checkedCount.toLocaleString('en-GB')} companies against Companies House — all confirmation due dates and director names are already up to date.`
                    );
                } else {
                    setDirectorSyncProgress('Could not retrieve live records from Companies House.');
                }
            }
        } catch (err) {
            if (directorSyncRunIdRef.current === runId) {
                console.error('[Full List Director Sync Error]', err);
                setSyncingDirectors(false);
                setError(err.message || 'Failed during full-list sync.');
            }
        }
    };

    // ─── Helper: Build Supabase companies query URL using Keyset Cursor ───
    const buildCompaniesCursorUrl = (dueSoonOnly, limit, cursor = null) => {
        if (!dueSoonOnly) {
            const cursorFilter = cursor && cursor.id !== undefined && cursor.id !== null
                ? `&id=lt.${encodeURIComponent(cursor.id)}`
                : '';

            return (
                `${SUPABASE_URL}/rest/v1/${COMPANIES_TABLE}` +
                `?select=${COMPANY_SELECT_COLUMNS}` +
                `${cursorFilter}` +
                `&order=id.desc` +
                `&limit=${limit}`
            );
        }

        const today = new Date();
        const threeMonthsFromNow = new Date();
        threeMonthsFromNow.setMonth(today.getMonth() + 3);

        const formatISODate = (d) => {
            const year = d.getFullYear();
            const month = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');
            return `${year}-${month}-${day}`;
        };

        const todayStr = formatISODate(today);
        const threeMonthsStr = formatISODate(threeMonthsFromNow);

        let cursorFilter = '';
        if (cursor && cursor.next_confirmation_statement && cursor.id !== undefined && cursor.id !== null) {
            const d = cursor.next_confirmation_statement;
            const id = cursor.id;
            cursorFilter = `&or=(next_confirmation_statement.gt.${d},and(next_confirmation_statement.eq.${d},id.gt.${id}))`;
        }

        return (
            `${SUPABASE_URL}/rest/v1/${COMPANIES_TABLE}` +
            `?select=${COMPANY_SELECT_COLUMNS}` +
            `&next_confirmation_statement=gte.${todayStr}` +
            `&next_confirmation_statement=lte.${threeMonthsStr}` +
            `&${COMPANY_EMAIL_COLUMN}=not.is.null` +
            `&${COMPANY_EMAIL_COLUMN}=neq.` +
            `${cursorFilter}` +
            `&order=next_confirmation_statement.asc,id.asc` +
            `&limit=${limit}`
        );
    };

    // ─── Export companies to CSV with Folder/File Picker ───
    const handleExportCSV = async (dueSoonOnly = false) => {
        setError(null);
        setExportMessage(null);

        const todayDate = new Date().toISOString().slice(0, 10);
        const suggestedName = dueSoonOnly
            ? `confirmation_statements_due_${todayDate}.csv`
            : `companies_${todayDate}.csv`;

        let fileHandle = null;

        if (typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function') {
            try {
                fileHandle = await window.showSaveFilePicker({
                    suggestedName,
                    types: [
                        {
                            description: 'CSV File',
                            accept: { 'text/csv': ['.csv'] },
                        },
                    ],
                });
            } catch (pickerErr) {
                if (pickerErr && pickerErr.name === 'AbortError') {
                    return;
                }
                console.warn('[SaveFilePicker fallback]', pickerErr);
                fileHandle = null;
            }
        }

        setExporting(true);
        setExportMessage('Fetching records for CSV export...');

        try {
            const batchSize = 100;
            let cursor = null;
            let allRows = [];

            const inMemoryDirectorMap = new Map();
            supabaseCompanies.forEach((c) => {
                if (c.first_name || c.last_name || c.next_confirmation_statement) {
                    inMemoryDirectorMap.set(c.id ?? c.company_number, {
                        first_name: c.first_name || '',
                        last_name: c.last_name || '',
                        next_confirmation_statement: c.next_confirmation_statement || null,
                    });
                }
            });

            while (allRows.length < MAX_EXPORT_ROWS) {
                const remaining = MAX_EXPORT_ROWS - allRows.length;
                const fetchLimit = Math.min(batchSize, remaining);
                const url = buildCompaniesCursorUrl(dueSoonOnly, fetchLimit, cursor);

                const res = await fetch(url, {
                    method: 'GET',
                    headers: supabaseHeaders,
                });

                if (!res.ok) {
                    const errorText = await res.text();
                    throw new Error(`Supabase Export Error (${res.status}): ${errorText}`);
                }

                const batch = await res.json();
                if (!Array.isArray(batch) || batch.length === 0) break;

                const mergedBatch = batch.map((row) => {
                    const mem = inMemoryDirectorMap.get(row.id ?? row.company_number);
                    return {
                        ...row,
                        first_name: row.first_name || mem?.first_name || '',
                        last_name: row.last_name || mem?.last_name || '',
                        next_confirmation_statement:
                            mem?.next_confirmation_statement || row.next_confirmation_statement || null,
                    };
                });

                allRows = allRows.concat(mergedBatch);
                setExportMessage(`Fetching records for CSV export (${allRows.length.toLocaleString('en-GB')} loaded)...`);

                if (batch.length < fetchLimit) break;

                const lastRow = batch[batch.length - 1];
                cursor = {
                    id: lastRow.id,
                    next_confirmation_statement: lastRow.next_confirmation_statement,
                };
            }

            if (allRows.length === 0) {
                if (fileHandle) {
                    const writable = await fileHandle.createWritable();
                    await writable.write('');
                    await writable.close();
                }
                setExportMessage('No records found to export.');
                return;
            }

            const headers = Object.keys(allRows[0]);
            const escapeCSV = (val) => {
                if (val === null || val === undefined) return '';
                const str = String(val);
                if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
                    return `"${str.replace(/"/g, '""')}"`;
                }
                return str;
            };

            const csvLines = [
                headers.map(escapeCSV).join(','),
                ...allRows.map((row) => headers.map((h) => escapeCSV(row[h])).join(',')),
            ];
            const csvContent = '\uFEFF' + csvLines.join('\r\n');

            const cappedNote = allRows.length >= MAX_EXPORT_ROWS
                ? ` (capped at ${MAX_EXPORT_ROWS.toLocaleString('en-GB')} rows for browser stability)`
                : '';

            if (fileHandle) {
                const writable = await fileHandle.createWritable();
                await writable.write(csvContent);
                await writable.close();
                setExportMessage(`Exported ${allRows.length.toLocaleString('en-GB')} companies to CSV${cappedNote}.`);
            } else {
                const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
                const blobUrl = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = blobUrl;
                link.setAttribute('download', suggestedName);
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                URL.revokeObjectURL(blobUrl);
                setExportMessage(`Downloaded ${allRows.length.toLocaleString('en-GB')} companies to CSV${cappedNote}.`);
            }
        } catch (err) {
            console.error('[CSV Export Error]', err);
            setExportMessage(null);
            setError('Failed to export CSV: ' + (err.message || 'Unknown error'));
        } finally {
            setExporting(false);
        }
    };

    // ─── Calculate financial stats directly from `transactions` table ───
    const fetchTransactionStats = async () => {
        setStatsLoading(true);
        try {
            const res = await fetch(
                `${SUPABASE_URL}/rest/v1/transactions?select=total_charged,cost`,
                {
                    method: 'GET',
                    headers: supabaseHeaders,
                }
            );

            if (!res.ok) {
                const errorText = await res.text();
                throw new Error(`transactions Error (${res.status}): ${errorText}`);
            }

            const data = await res.json();
            const rows = Array.isArray(data) ? data : [];

            const totals = rows.reduce(
                (acc, row) => {
                    acc.total_taken += Number(row.total_charged ?? 0);
                    acc.total_cost += Number(row.cost ?? 0);
                    acc.total_transactions += 1;
                    return acc;
                },
                { total_taken: 0, total_cost: 0, total_transactions: 0 }
            );

            setStats({
                total_taken: totals.total_taken,
                total_transactions: totals.total_transactions,
                total_cost: totals.total_cost,
                total_profit: totals.total_taken - totals.total_cost,
            });
        } catch (err) {
            console.error('[transactions stats fetch error]', err);
        } finally {
            setStatsLoading(false);
        }
    };

    useEffect(() => {
        if (isAuthenticated) {
            fetchTransactionStats();
        }
    }, [isAuthenticated]);

    // ─── Handle Sign Out ───
    const handleLogout = async () => {
        directorSyncRunIdRef.current += 1;
        await supabase?.auth.signOut();
        setAdminSession(null);
        setAuthError(null);
        setMobileMenuOpen(false);
        setView('search');
        setSelectedCompany(null);
        setCompany(null);
        setHasSearched(false);
        setError(null);
        setExportMessage(null);
        setSyncingDirectors(false);
        setDirectorSyncProgress('');
        setSupabaseCompanies([]);
        setPageCursors([null]);
        setHasMorePages(false);
        setPlannedCount(null);
        setCharges([]);
        setChargesError(null);
        setChargesSuccess(null);
        setEditingChargeId(null);
        setCosts([]);
        setCostsError(null);
        setCostsSuccess(null);
        setEditingCostId(null);
    };

    // ─── Fetch companies from Supabase using Cursor Pagination ───
    const fetchSupabaseCompanies = async (
        targetPage = 1,
        dueSoonOnly = false,
        customCursors = pageCursors,
        forceRefreshCount = false
    ) => {
        directorSyncRunIdRef.current += 1;
        setSyncingDirectors(false);
        setDirectorSyncProgress('');
        setLoading(true);
        setError(null);
        setExportMessage(null);

        try {
            const cursor = targetPage === 1 ? null : customCursors[targetPage - 1] || null;
            const url = buildCompaniesCursorUrl(dueSoonOnly, itemsPerPage, cursor);

            // Only request total row count on Page 1 (unfiltered by cursor) so `totalPages` represents
            // the full dataset rather than shrinking as the cursor moves forward.
            const shouldFetchTotalCount = targetPage === 1 || forceRefreshCount || plannedCount === null;
            const requestHeaders = { ...supabaseHeaders };
            if (shouldFetchTotalCount) {
                requestHeaders.Prefer = dueSoonOnly ? 'count=exact' : 'count=planned';
            }

            const res = await fetch(url, {
                method: 'GET',
                headers: requestHeaders,
            });

            if (!res.ok) {
                const errorText = await res.text();
                throw new Error(`Supabase Error (${res.status}): ${errorText}`);
            }

            if (shouldFetchTotalCount) {
                const contentRange = res.headers.get('content-range');
                if (contentRange && contentRange.includes('/')) {
                    const total = parseInt(contentRange.split('/')[1], 10);
                    if (!isNaN(total) && total >= 0) {
                        setPlannedCount(total);
                    }
                }
            }

            const data = await res.json();
            const pageRows = Array.isArray(data) ? data : [];

            if (pageRows.length === 0 && targetPage > 1) {
                setHasMorePages(false);
                setExportMessage('You have reached the end of the list.');
                return;
            }

            if (pageRows.length > 0) {
                const lastRow = pageRows[pageRows.length - 1];
                const nextCursor = {
                    id: lastRow.id,
                    next_confirmation_statement: lastRow.next_confirmation_statement,
                };
                const updatedCursors = [...customCursors];
                updatedCursors[targetPage] = nextCursor;
                setPageCursors(updatedCursors);
            }

            setHasMorePages(pageRows.length === itemsPerPage);
            setSupabaseCompanies(pageRows);
            setPage(targetPage);
        } catch (err) {
            console.error('[Supabase fetch error]', err);
            setError('Failed to load database records: ' + err.message);
        } finally {
            setLoading(false);
        }
    };

    // ─── Manage Charges CRUD (Supabase `charges` table) ───
    const fetchCharges = async () => {
        setChargesLoading(true);
        setChargesError(null);

        try {
            const res = await fetch(`${SUPABASE_URL}/rest/v1/charges?select=*&order=id.asc`, {
                method: 'GET',
                headers: supabaseHeaders,
            });

            if (!res.ok) {
                const errText = await res.text();
                throw new Error(`Could not load charges (${res.status}): ${errText}`);
            }

            const data = await res.json();
            setCharges(Array.isArray(data) ? data : []);
        } catch (err) {
            console.error('[Charges fetch error]', err);
            setChargesError(err.message || 'Failed to load charges.');
        } finally {
            setChargesLoading(false);
        }
    };

    const handleAddCharge = async (e) => {
        e.preventDefault();
        setChargesError(null);
        setChargesSuccess(null);

        const desc = newChargeDesc.trim();
        const feeNum = parseFloat(newChargeFee);

        if (!desc) {
            setChargesError('Please enter a charge description.');
            return;
        }
        if (isNaN(feeNum) || feeNum < 0) {
            setChargesError('Please enter a valid non-negative fee.');
            return;
        }

        setChargeSaving(true);
        try {
            const res = await fetch(`${SUPABASE_URL}/rest/v1/charges`, {
                method: 'POST',
                headers: { ...supabaseHeaders, Prefer: 'return=representation' },
                body: JSON.stringify({ description: desc, fee: feeNum }),
            });

            if (!res.ok) {
                const errText = await res.text();
                throw new Error(`Could not add charge (${res.status}): ${errText}`);
            }

            const inserted = await res.json();
            if (Array.isArray(inserted) && inserted.length > 0) {
                setCharges((prev) => [...prev, inserted[0]]);
            } else {
                await fetchCharges();
            }

            setNewChargeDesc('');
            setNewChargeFee('');
            setChargesSuccess('Charge added successfully.');
        } catch (err) {
            console.error('[Add charge error]', err);
            setChargesError(err.message || 'Failed to add charge.');
        } finally {
            setChargeSaving(false);
        }
    };

    const handleStartEditCharge = (item) => {
        setEditingChargeId(item.id);
        setEditChargeDesc(item.description || '');
        setEditChargeFee(item.fee !== null && item.fee !== undefined ? String(item.fee) : '');
        setChargesError(null);
        setChargesSuccess(null);
    };

    const handleCancelEditCharge = () => {
        setEditingChargeId(null);
        setEditChargeDesc('');
        setEditChargeFee('');
    };

    const handleSaveEditCharge = async (id) => {
        setChargesError(null);
        setChargesSuccess(null);

        const desc = editChargeDesc.trim();
        const feeNum = parseFloat(editChargeFee);

        if (!desc) {
            setChargesError('Description cannot be empty.');
            return;
        }
        if (isNaN(feeNum) || feeNum < 0) {
            setChargesError('Please enter a valid non-negative fee.');
            return;
        }

        setChargeSaving(true);
        try {
            const res = await fetch(`${SUPABASE_URL}/rest/v1/charges?id=eq.${id}`, {
                method: 'PATCH',
                headers: { ...supabaseHeaders, Prefer: 'return=representation' },
                body: JSON.stringify({ description: desc, fee: feeNum }),
            });

            if (!res.ok) {
                const errText = await res.text();
                throw new Error(`Could not update charge (${res.status}): ${errText}`);
            }

            const updated = await res.json();
            const updatedRow = Array.isArray(updated) && updated.length > 0 ? updated[0] : { id, description: desc, fee: feeNum };

            setCharges((prev) => prev.map((c) => (c.id === id ? { ...c, ...updatedRow } : c)));
            setEditingChargeId(null);
            setChargesSuccess('Charge updated.');
        } catch (err) {
            console.error('[Update charge error]', err);
            setChargesError(err.message || 'Failed to update charge.');
        } finally {
            setChargeSaving(false);
        }
    };

    const handleDeleteCharge = async (id) => {
        setChargesError(null);
        setChargesSuccess(null);

        try {
            const res = await fetch(`${SUPABASE_URL}/rest/v1/charges?id=eq.${id}`, {
                method: 'DELETE',
                headers: supabaseHeaders,
            });

            if (!res.ok) {
                const errText = await res.text();
                throw new Error(`Could not delete charge (${res.status}): ${errText}`);
            }

            setCharges((prev) => prev.filter((c) => c.id !== id));
            setChargesSuccess('Charge deleted.');
        } catch (err) {
            console.error('[Delete charge error]', err);
            setChargesError(err.message || 'Failed to delete charge.');
        }
    };

    // ─── Manage Costs CRUD (Supabase `cost` table) ───
    const fetchCosts = async () => {
        setCostsLoading(true);
        setCostsError(null);

        try {
            const res = await fetch(`${SUPABASE_URL}/rest/v1/cost?select=*&order=id.asc`, {
                method: 'GET',
                headers: supabaseHeaders,
            });

            if (!res.ok) {
                const errText = await res.text();
                throw new Error(`Could not load costs (${res.status}): ${errText}`);
            }

            const data = await res.json();
            setCosts(Array.isArray(data) ? data : []);
        } catch (err) {
            console.error('[Costs fetch error]', err);
            setCostsError(err.message || 'Failed to load costs.');
        } finally {
            setCostsLoading(false);
        }
    };

    const handleAddCost = async (e) => {
        e.preventDefault();
        setCostsError(null);
        setCostsSuccess(null);

        const desc = newCostDesc.trim();
        const chargeNum = parseFloat(newCostCharge);

        if (!desc) {
            setCostsError('Please enter a cost description.');
            return;
        }
        if (isNaN(chargeNum) || chargeNum < 0) {
            setCostsError('Please enter a valid non-negative cost.');
            return;
        }

        setCostSaving(true);
        try {
            const res = await fetch(`${SUPABASE_URL}/rest/v1/cost`, {
                method: 'POST',
                headers: { ...supabaseHeaders, Prefer: 'return=representation' },
                body: JSON.stringify({ description: desc, charge: chargeNum }),
            });

            if (!res.ok) {
                const errText = await res.text();
                throw new Error(`Could not add cost (${res.status}): ${errText}`);
            }

            const inserted = await res.json();
            if (Array.isArray(inserted) && inserted.length > 0) {
                setCosts((prev) => [...prev, inserted[0]]);
            } else {
                await fetchCosts();
            }

            setNewCostDesc('');
            setNewCostCharge('');
            setCostsSuccess('Cost added successfully.');
        } catch (err) {
            console.error('[Add cost error]', err);
            setCostsError(err.message || 'Failed to add cost.');
        } finally {
            setCostSaving(false);
        }
    };

    const handleStartEditCost = (item) => {
        setEditingCostId(item.id);
        setEditCostDesc(item.description || '');
        setEditCostCharge(item.charge !== null && item.charge !== undefined ? String(item.charge) : '');
        setCostsError(null);
        setCostsSuccess(null);
    };

    const handleCancelEditCost = () => {
        setEditingCostId(null);
        setEditCostDesc('');
        setEditCostCharge('');
    };

    const handleSaveEditCost = async (id) => {
        setCostsError(null);
        setCostsSuccess(null);

        const desc = editCostDesc.trim();
        const chargeNum = parseFloat(editCostCharge);

        if (!desc) {
            setCostsError('Description cannot be empty.');
            return;
        }
        if (isNaN(chargeNum) || chargeNum < 0) {
            setCostsError('Please enter a valid non-negative cost.');
            return;
        }

        setCostSaving(true);
        try {
            const res = await fetch(`${SUPABASE_URL}/rest/v1/cost?id=eq.${id}`, {
                method: 'PATCH',
                headers: { ...supabaseHeaders, Prefer: 'return=representation' },
                body: JSON.stringify({ description: desc, charge: chargeNum }),
            });

            if (!res.ok) {
                const errText = await res.text();
                throw new Error(`Could not update cost (${res.status}): ${errText}`);
            }

            const updated = await res.json();
            const updatedRow = Array.isArray(updated) && updated.length > 0 ? updated[0] : { id, description: desc, charge: chargeNum };

            setCosts((prev) => prev.map((c) => (c.id === id ? { ...c, ...updatedRow } : c)));
            setEditingCostId(null);
            setCostsSuccess('Cost updated.');
        } catch (err) {
            console.error('[Update cost error]', err);
            setCostsError(err.message || 'Failed to update cost.');
        } finally {
            setCostSaving(false);
        }
    };

    const handleDeleteCost = async (id) => {
        setCostsError(null);
        setCostsSuccess(null);

        try {
            const res = await fetch(`${SUPABASE_URL}/rest/v1/cost?id=eq.${id}`, {
                method: 'DELETE',
                headers: supabaseHeaders,
            });

            if (!res.ok) {
                const errText = await res.text();
                throw new Error(`Could not delete cost (${res.status}): ${errText}`);
            }

            setCosts((prev) => prev.filter((c) => c.id !== id));
            setCostsSuccess('Cost deleted.');
        } catch (err) {
            console.error('[Delete cost error]', err);
            setCostsError(err.message || 'Failed to delete cost.');
        }
    };

    // ─── Companies House Search ───
    const handleSearch = async (e) => {
        e.preventDefault();
        const trimmed = query.trim();
        if (!trimmed) return;

        setLoading(true);
        setError(null);
        setCompany(null);
        setHasSearched(true);

        // The proxy adds the Companies House key server-side.
        const headers = { Accept: 'application/json' };

        try {
            let companyNumber = normalizeCompanyNumber(trimmed);

            if (!/^[A-Z0-9]{8}$/.test(companyNumber)) {
                const searchUrl = `${CH_API_BASE}/search/companies?q=${encodeURIComponent(trimmed)}&items_per_page=1`;
                const searchRes = await fetch(searchUrl, { headers, cache: 'no-store' });

                if (!searchRes.ok) {
                    const errBody = await searchRes.text();
                    throw new Error(`Search failed (${searchRes.status}): ${errBody.slice(0, 150)}`);
                }

                const searchData = await searchRes.json();
                if (!searchData.items || searchData.items.length === 0) {
                    setError(`No company found matching "${trimmed}".`);
                    setLoading(false);
                    return;
                }
                companyNumber = normalizeCompanyNumber(searchData.items[0].company_number);
            }

            const profileUrl = `${CH_API_BASE}/company/${encodeURIComponent(companyNumber)}`;
            const profileRes = await fetch(profileUrl, { headers, cache: 'no-store' });

            if (!profileRes.ok) {
                if (profileRes.status === 404) {
                    throw new Error(`Company number "${companyNumber}" was not found.`);
                }
                const errBody = await profileRes.text();
                throw new Error(`Profile lookup failed (${profileRes.status}): ${errBody.slice(0, 150)}`);
            }

            const profileData = await profileRes.json();
            setCompany(profileData);
        } catch (err) {
            console.error('[Companies House API Error]', err);
            setError(err.message || 'An unexpected error occurred.');
        } finally {
            setLoading(false);
        }
    };

    const formatDate = (dateStr) => {
        if (!dateStr) return 'N/A';
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return dateStr;
        return d.toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
        });
    };

    const formatCurrency = (val) => {
        const num = Number(val ?? 0);
        return `£${num.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    };

    const formatAddress = (addr) => {
        if (!addr) return 'N/A';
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
    };

    const switchView = (targetView) => {
        setView(targetView);
        setSelectedCompany(null);
        setError(null);
        setExportMessage(null);
        setMobileMenuOpen(false);
        if (targetView === 'companies' || targetView === 'dueSoon') {
            const resetCursors = [null];
            setPageCursors(resetCursors);
            setHasMorePages(false);
            setPlannedCount(null);
            fetchSupabaseCompanies(1, targetView === 'dueSoon', resetCursors, true);
        } else if (targetView === 'charges') {
            fetchCharges();
        } else if (targetView === 'costs') {
            fetchCosts();
        }
    };

    // Ensure totalPages never displays lower than the current page (or page + 1 when more pages exist)
    const rawTotalPages = plannedCount && plannedCount > 0 ? Math.ceil(plannedCount / itemsPerPage) : null;
    const minKnownPages = hasMorePages ? page + 1 : page;
    const totalPages = rawTotalPages ? Math.max(rawTotalPages, minKnownPages) : null;

    const renderPaginationBar = (marginStyle) => (
        <div style={{ ...styles.pagination, ...marginStyle }}>
            <button
                disabled={page <= 1 || loading}
                onClick={() => fetchSupabaseCompanies(page - 1, view === 'dueSoon')}
                style={{
                    ...styles.pageButton,
                    opacity: page <= 1 || loading ? 0.5 : 1,
                    cursor: page <= 1 || loading ? 'not-allowed' : 'pointer',
                }}
            >
                Previous
            </button>
            <span style={styles.pageInfo}>
                Page {page.toLocaleString('en-GB')}
                {totalPages
                    ? ` of ${totalPages.toLocaleString('en-GB')}`
                    : hasMorePages
                        ? ' of many'
                        : ''}
            </span>
            <button
                disabled={!hasMorePages || loading}
                onClick={() => fetchSupabaseCompanies(page + 1, view === 'dueSoon')}
                style={{
                    ...styles.pageButton,
                    opacity: !hasMorePages || loading ? 0.5 : 1,
                    cursor: !hasMorePages || loading ? 'not-allowed' : 'pointer',
                }}
            >
                Next
            </button>
        </div>
    );

    // ─── Login Screen ───
    if (!isAuthenticated) {
        return (
            <div style={styles.loginWrapper}>
                <div style={styles.loginCard}>
                    <img src={homeGif} alt="NoirSoft Logo" style={styles.loginLogo} />
                    <h2 style={styles.loginTitle}>Admin Portal</h2>
                    <p style={styles.loginSubtitle}>
                        Sign in with a one-time code. Only accounts on the admin list can continue.
                    </p>

                    {authError && (
                        <div style={styles.loginError} role="alert">
                            {authError}
                        </div>
                    )}

                    {!sessionChecked ? (
                        <p style={styles.loginSubtitle}>Checking your session…</p>
                    ) : (
                        <div className="cf-admin-signin">
                            <SignInStyles />
                            <SignIn
                                companyNumber=""
                                onSignedIn={(nextSession) => {
                                    setAuthError(null);
                                    setAdminSession(nextSession);
                                }}
                            />
                        </div>
                    )}
                </div>
            </div>
        );
    }

    // ─── Authenticated Dashboard ───
    return (
        <div style={styles.pageWrapper}>
            {/* Top Navigation Bar */}
            <header style={{ ...styles.navbar, padding: isMobile ? '12px 16px' : '12px 32px' }}>
                <div style={styles.navLeft}>
                    <img
                        src={homeGif}
                        alt="Logo"
                        style={{ ...styles.navLogo, height: isMobile ? '44px' : '56px' }}
                        onClick={() => switchView('search')}
                    />
                    <span style={{ ...styles.navBrand, fontSize: isMobile ? '15px' : '18px' }}>
                        NoirSoft Admin
                    </span>
                </div>

                {isMobile ? (
                    <button
                        type="button"
                        onClick={() => setMobileMenuOpen((prev) => !prev)}
                        aria-label="Toggle Menu"
                        style={styles.hamburgerButton}
                    >
                        {mobileMenuOpen ? '✕' : '☰'}
                    </button>
                ) : (
                    <nav style={styles.navLinks}>
                        <button
                            onClick={() => switchView('search')}
                            style={{
                                ...styles.navButton,
                                ...(view === 'search' ? styles.navButtonActive : {}),
                            }}
                        >
                            CH Search
                        </button>
                        <button
                            onClick={() => switchView('companies')}
                            style={{
                                ...styles.navButton,
                                ...(view === 'companies' ? styles.navButtonActive : {}),
                            }}
                        >
                            Companies
                        </button>
                        <button
                            onClick={() => switchView('dueSoon')}
                            style={{
                                ...styles.navButton,
                                ...(view === 'dueSoon' ? styles.navButtonActive : {}),
                            }}
                        >
                            Confirmation Due
                        </button>
                        <button
                            onClick={() => switchView('charges')}
                            style={{
                                ...styles.navButton,
                                ...(view === 'charges' ? styles.navButtonActive : {}),
                            }}
                        >
                            Manage Charges
                        </button>
                        <button
                            onClick={() => switchView('costs')}
                            style={{
                                ...styles.navButton,
                                ...(view === 'costs' ? styles.navButtonActive : {}),
                            }}
                        >
                            Manage Costs
                        </button>
                        <button onClick={handleLogout} style={styles.logoutButton}>
                            Logout
                        </button>
                    </nav>
                )}
            </header>

            {/* Mobile Dropdown Navigation Drawer */}
            {isMobile && mobileMenuOpen && (
                <div style={styles.mobileDrawer}>
                    <button
                        onClick={() => switchView('search')}
                        style={{
                            ...styles.mobileNavButton,
                            ...(view === 'search' ? styles.navButtonActive : {}),
                        }}
                    >
                        CH Search
                    </button>
                    <button
                        onClick={() => switchView('companies')}
                        style={{
                            ...styles.mobileNavButton,
                            ...(view === 'companies' ? styles.navButtonActive : {}),
                        }}
                    >
                        Companies
                    </button>
                    <button
                        onClick={() => switchView('dueSoon')}
                        style={{
                            ...styles.mobileNavButton,
                            ...(view === 'dueSoon' ? styles.navButtonActive : {}),
                        }}
                    >
                        Confirmation Due
                    </button>
                    <button
                        onClick={() => switchView('charges')}
                        style={{
                            ...styles.mobileNavButton,
                            ...(view === 'charges' ? styles.navButtonActive : {}),
                        }}
                    >
                        Manage Charges
                    </button>
                    <button
                        onClick={() => switchView('costs')}
                        style={{
                            ...styles.mobileNavButton,
                            ...(view === 'costs' ? styles.navButtonActive : {}),
                        }}
                    >
                        Manage Costs
                    </button>
                    <button onClick={handleLogout} style={styles.mobileLogoutButton}>
                        Logout
                    </button>
                </div>
            )}

            {/* Main Content */}
            <main style={{ ...styles.container, padding: isMobile ? '16px 12px 48px' : '28px 20px 60px' }}>
                {/* Live Financial Summary Bar (from `transactions` table) */}
                <div style={styles.statsBar}>
                    <div style={styles.statCard}>
                        <span style={styles.statLabel}>Total Taken</span>
                        <span style={styles.statValue}>
                            {statsLoading ? '...' : formatCurrency(stats.total_taken)}
                        </span>
                    </div>
                    <div style={styles.statCard}>
                        <span style={styles.statLabel}>Total Transactions</span>
                        <span style={styles.statValue}>
                            {statsLoading ? '...' : stats.total_transactions.toLocaleString('en-GB')}
                        </span>
                    </div>
                    <div style={styles.statCard}>
                        <span style={styles.statLabel}>Total Cost</span>
                        <span style={{ ...styles.statValue, color: '#b45309' }}>
                            {statsLoading ? '...' : formatCurrency(stats.total_cost)}
                        </span>
                    </div>
                    <div style={styles.statCard}>
                        <span style={styles.statLabel}>Total Profit</span>
                        <span
                            style={{
                                ...styles.statValue,
                                color: stats.total_profit >= 0 ? '#065f46' : '#991b1b',
                            }}
                        >
                            {statsLoading ? '...' : formatCurrency(stats.total_profit)}
                        </span>
                    </div>
                </div>

                {/* VIEW 1: COMPANIES HOUSE LIVE SEARCH */}
                {view === 'search' && (
                    <>
                        <div style={styles.header}>
                            <h1 style={{ ...styles.title, fontSize: isMobile ? '22px' : '26px' }}>
                                UK Company Confirmation Statement Lookup
                            </h1>
                            <p style={styles.subtitle}>
                                Search by company name or 8-character Companies House number
                            </p>
                        </div>

                        <form
                            onSubmit={handleSearch}
                            style={{
                                ...styles.form,
                                flexDirection: isMobile ? 'column' : 'row',
                            }}
                        >
                            <input
                                type="text"
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                placeholder="e.g. Tesco PLC or 00445790"
                                style={styles.input}
                                disabled={loading}
                            />
                            <button
                                type="submit"
                                style={{
                                    ...styles.button,
                                    width: isMobile ? '100%' : 'auto',
                                    opacity: loading || !query.trim() ? 0.6 : 1,
                                    cursor: loading || !query.trim() ? 'not-allowed' : 'pointer',
                                }}
                                disabled={loading || !query.trim()}
                            >
                                {loading ? 'Searching...' : 'Search'}
                            </button>
                        </form>

                        {error && (
                            <div style={styles.errorBox}>
                                <strong>Error:</strong> {error}
                            </div>
                        )}

                        {company && (
                            <div style={{ ...styles.card, padding: isMobile ? '16px' : '24px' }}>
                                <div style={styles.cardHeader}>
                                    <h2 style={{ ...styles.companyName, fontSize: isMobile ? '18px' : '22px' }}>
                                        {company.company_name}
                                    </h2>
                                    <span
                                        style={{
                                            ...styles.badge,
                                            backgroundColor: company.company_status === 'active' ? '#dcfce7' : '#fee2e2',
                                            color: company.company_status === 'active' ? '#166534' : '#991b1b',
                                        }}
                                    >
                                        {company.company_status?.toUpperCase() || 'UNKNOWN'}
                                    </span>
                                </div>

                                <p style={styles.companyMeta}>
                                    Company Number: <strong>{company.company_number}</strong> • Incorporated:{' '}
                                    {formatDate(company.date_of_creation)}
                                </p>

                                {company.confirmation_statement ? (
                                    <div
                                        style={{
                                            ...styles.highlightBox,
                                            backgroundColor: company.confirmation_statement.overdue ? '#fef2f2' : '#eff6ff',
                                            borderColor: company.confirmation_statement.overdue ? '#fecaca' : '#bfdbfe',
                                        }}
                                    >
                                        <div style={styles.highlightLabel}>NEXT CONFIRMATION STATEMENT DUE</div>
                                        <div
                                            style={{
                                                ...styles.highlightDate,
                                                fontSize: isMobile ? '20px' : '24px',
                                                color: company.confirmation_statement.overdue ? '#dc2626' : '#1d4ed8',
                                            }}
                                        >
                                            {formatDate(company.confirmation_statement.next_due)}
                                            {company.confirmation_statement.overdue && ' (OVERDUE)'}
                                        </div>
                                        <div style={styles.subDetails}>
                                            <span>
                                                Next made up to: <strong>{formatDate(company.confirmation_statement.next_made_up_to)}</strong>
                                            </span>
                                            <span>
                                                Last made up to: <strong>{formatDate(company.confirmation_statement.last_made_up_to)}</strong>
                                            </span>
                                        </div>
                                    </div>
                                ) : (
                                    <div style={styles.neutralBox}>
                                        No confirmation statement schedule applies to this entity type ({company.type}).
                                    </div>
                                )}

                                <div style={styles.detailsSection}>
                                    <div style={styles.detailRow}>
                                        <span style={styles.detailLabel}>Company Type:</span>
                                        <span>{company.type || 'N/A'}</span>
                                    </div>
                                    <div style={styles.detailRow}>
                                        <span style={styles.detailLabel}>Registered Office:</span>
                                        <span>{formatAddress(company.registered_office_address)}</span>
                                    </div>
                                </div>
                            </div>
                        )}

                        {!loading && !company && !error && !hasSearched && (
                            <div style={styles.placeholder}>
                                Enter a UK company name or registration number above to check its confirmation statement due date.
                            </div>
                        )}
                    </>
                )}

                {/* VIEW 2 & 3: SUPABASE COMPANIES / DUE SOON */}
                {(view === 'companies' || view === 'dueSoon') && (
                    <div>
                        <div style={styles.listHeader}>
                            <div>
                                <h1 style={{ ...styles.title, fontSize: isMobile ? '22px' : '26px', marginBottom: '4px' }}>
                                    {view === 'dueSoon'
                                        ? 'Confirmation Statements Due (Next 3 Months)'
                                        : 'All Companies in Database'}
                                </h1>
                                <p style={{ ...styles.subtitle, margin: 0 }}>
                                    {view === 'dueSoon'
                                        ? 'Showing companies with an email address due within the next 3 months'
                                        : 'Showing stored company records'}
                                    {plannedCount
                                        ? ` (${view === 'companies' ? '~' : ''}${plannedCount.toLocaleString('en-GB')} total)`
                                        : ''}
                                </p>
                            </div>

                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                {view === 'dueSoon' && !syncingDirectors && (
                                    <button
                                        onClick={() => enrichDueSoonDirectors()}
                                        disabled={loading || supabaseCompanies.length === 0}
                                        style={{
                                            ...styles.refreshButton,
                                            backgroundColor: '#eff6ff',
                                            borderColor: '#bfdbfe',
                                            color: '#1d4ed8',
                                            opacity: loading || supabaseCompanies.length === 0 ? 0.6 : 1,
                                            cursor: loading || supabaseCompanies.length === 0 ? 'not-allowed' : 'pointer',
                                        }}
                                    >
                                        Sync All Directors
                                    </button>
                                )}

                                {view === 'dueSoon' && syncingDirectors && (
                                    <button
                                        onClick={handleStopDirectorSync}
                                        style={{
                                            ...styles.refreshButton,
                                            backgroundColor: '#fef2f2',
                                            borderColor: '#fecaca',
                                            color: '#dc2626',
                                        }}
                                    >
                                        Stop Sync
                                    </button>
                                )}

                                <button
                                    onClick={() => handleExportCSV(view === 'dueSoon')}
                                    disabled={loading || exporting}
                                    style={{
                                        ...styles.exportButton,
                                        opacity: loading || exporting ? 0.6 : 1,
                                        cursor: loading || exporting ? 'not-allowed' : 'pointer',
                                    }}
                                >
                                    {exporting ? 'Exporting CSV...' : 'Export to CSV'}
                                </button>

                                <button
                                    onClick={() => {
                                        const resetCursors = [null];
                                        setPageCursors(resetCursors);
                                        setHasMorePages(false);
                                        setPlannedCount(null);
                                        fetchSupabaseCompanies(1, view === 'dueSoon', resetCursors, true);
                                    }}
                                    disabled={loading}
                                    style={styles.refreshButton}
                                >
                                    {loading ? 'Refreshing...' : 'Refresh'}
                                </button>
                            </div>
                        </div>

                        {directorSyncProgress && (
                            <div style={styles.infoBox}>
                                {directorSyncProgress}
                            </div>
                        )}

                        {exportMessage && (
                            <div style={styles.successBox}>
                                {exportMessage}
                            </div>
                        )}

                        {error && (
                            <div style={styles.errorBox}>
                                <strong>Error:</strong> {error}
                            </div>
                        )}

                        {selectedCompany ? (
                            <div style={{ ...styles.card, padding: isMobile ? '16px' : '24px' }}>
                                <button
                                    onClick={() => setSelectedCompany(null)}
                                    style={styles.backButton}
                                >
                                    ← Back to List
                                </button>

                                <h2 style={{ ...styles.companyName, fontSize: isMobile ? '18px' : '22px', marginTop: '12px' }}>
                                    {selectedCompany.company_name || 'Unnamed Company'}
                                </h2>

                                <div style={styles.detailsSection}>
                                    {Object.entries(selectedCompany).map(([key, val]) => (
                                        <div key={key} style={styles.detailRow}>
                                            <span style={styles.detailLabel}>{key}:</span>
                                            <span style={{ wordBreak: 'break-word' }}>
                                                {val !== null && val !== undefined && val !== '' ? String(val) : 'N/A'}
                                            </span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <>
                                {loading ? (
                                    <div style={styles.placeholder}>Loading records from Supabase...</div>
                                ) : supabaseCompanies.length === 0 ? (
                                    <div style={styles.placeholder}>No matching companies found.</div>
                                ) : (
                                    <>
                                        {/* Top Pagination Controls */}
                                        {renderPaginationBar({ marginTop: 0, marginBottom: '16px' })}

                                        <div style={styles.tableWrapper}>
                                            <table style={styles.table}>
                                                <thead>
                                                    <tr>
                                                        <th style={styles.th}>Company Name</th>
                                                        <th style={styles.th}>Number</th>
                                                        <th style={styles.th}>First Name</th>
                                                        <th style={styles.th}>Last Name</th>
                                                        <th style={styles.th}>Email</th>
                                                        <th style={styles.th}>Next Confirmation Due</th>
                                                        <th style={styles.th}>Action</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {supabaseCompanies.map((item, idx) => (
                                                        <tr key={item.id || item.company_number || idx} style={styles.tr}>
                                                            <td style={styles.td}>
                                                                <strong>{item.company_name || 'N/A'}</strong>
                                                            </td>
                                                            <td style={styles.td}>{item.company_number || 'N/A'}</td>
                                                            <td style={styles.td}>
                                                                {item.first_name || (
                                                                    <span style={{ color: '#9ca3af' }}>—</span>
                                                                )}
                                                            </td>
                                                            <td style={styles.td}>
                                                                {item.last_name || (
                                                                    <span style={{ color: '#9ca3af' }}>—</span>
                                                                )}
                                                            </td>
                                                            <td style={styles.td}>{item[COMPANY_EMAIL_COLUMN] || 'N/A'}</td>
                                                            <td style={styles.td}>
                                                                {formatDate(item.next_confirmation_statement)}
                                                            </td>
                                                            <td style={styles.td}>
                                                                <button
                                                                    onClick={() => setSelectedCompany(item)}
                                                                    style={styles.viewDetailBtn}
                                                                >
                                                                    View Details
                                                                </button>
                                                            </td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>

                                        {/* Bottom Pagination Controls */}
                                        {renderPaginationBar({ marginTop: '20px', marginBottom: 0 })}
                                    </>
                                )}
                            </>
                        )}
                    </div>
                )}

                {/* VIEW 4: MANAGE CHARGES (`charges` table) */}
                {view === 'charges' && (
                    <div>
                        <div style={styles.listHeader}>
                            <div>
                                <h1 style={{ ...styles.title, fontSize: isMobile ? '22px' : '26px', marginBottom: '4px' }}>
                                    Manage Charges
                                </h1>
                                <p style={{ ...styles.subtitle, margin: 0 }}>
                                    Create, update, or remove service charges in the <strong>charges</strong> table
                                </p>
                            </div>
                            <button
                                onClick={fetchCharges}
                                disabled={chargesLoading}
                                style={styles.refreshButton}
                            >
                                {chargesLoading ? 'Refreshing...' : 'Refresh'}
                            </button>
                        </div>

                        {chargesSuccess && <div style={styles.successBox}>{chargesSuccess}</div>}
                        {chargesError && (
                            <div style={styles.errorBox}>
                                <strong>Error:</strong> {chargesError}
                            </div>
                        )}

                        <div style={{ ...styles.card, padding: isMobile ? '16px' : '20px', marginBottom: '20px' }}>
                            <h3 style={{ margin: '0 0 12px', fontSize: '16px', color: '#111827' }}>Add New Charge</h3>
                            <form
                                onSubmit={handleAddCharge}
                                style={{
                                    display: 'flex',
                                    gap: '10px',
                                    flexDirection: isMobile ? 'column' : 'row',
                                }}
                            >
                                <input
                                    type="text"
                                    value={newChargeDesc}
                                    onChange={(e) => setNewChargeDesc(e.target.value)}
                                    placeholder="Description (e.g. Confirmation Statement Filing)"
                                    style={{ ...styles.input, flex: 2 }}
                                    disabled={chargeSaving}
                                />
                                <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={newChargeFee}
                                    onChange={(e) => setNewChargeFee(e.target.value)}
                                    placeholder="Fee (£)"
                                    style={{ ...styles.input, flex: 1 }}
                                    disabled={chargeSaving}
                                />
                                <button
                                    type="submit"
                                    disabled={chargeSaving}
                                    style={{
                                        ...styles.button,
                                        width: isMobile ? '100%' : 'auto',
                                        opacity: chargeSaving ? 0.6 : 1,
                                        cursor: chargeSaving ? 'not-allowed' : 'pointer',
                                    }}
                                >
                                    {chargeSaving ? 'Adding...' : 'Add Charge'}
                                </button>
                            </form>
                        </div>

                        {chargesLoading ? (
                            <div style={styles.placeholder}>Loading charges...</div>
                        ) : charges.length === 0 ? (
                            <div style={styles.placeholder}>No charges configured yet.</div>
                        ) : (
                            <div style={styles.tableWrapper}>
                                <table style={styles.table}>
                                    <thead>
                                        <tr>
                                            <th style={styles.th}>ID</th>
                                            <th style={styles.th}>Description</th>
                                            <th style={styles.th}>Fee (£)</th>
                                            <th style={styles.th}>Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {charges.map((item) => {
                                            const isEditing = editingChargeId === item.id;
                                            return (
                                                <tr key={item.id} style={styles.tr}>
                                                    <td style={styles.td}>{item.id}</td>
                                                    <td style={styles.td}>
                                                        {isEditing ? (
                                                            <input
                                                                type="text"
                                                                value={editChargeDesc}
                                                                onChange={(e) => setEditChargeDesc(e.target.value)}
                                                                style={styles.inlineInput}
                                                            />
                                                        ) : (
                                                            <strong>{item.description}</strong>
                                                        )}
                                                    </td>
                                                    <td style={styles.td}>
                                                        {isEditing ? (
                                                            <input
                                                                type="number"
                                                                step="0.01"
                                                                min="0"
                                                                value={editChargeFee}
                                                                onChange={(e) => setEditChargeFee(e.target.value)}
                                                                style={{ ...styles.inlineInput, width: '110px' }}
                                                            />
                                                        ) : (
                                                            formatCurrency(item.fee)
                                                        )}
                                                    </td>
                                                    <td style={styles.td}>
                                                        <div style={{ display: 'flex', gap: '8px' }}>
                                                            {isEditing ? (
                                                                <>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleSaveEditCharge(item.id)}
                                                                        disabled={chargeSaving}
                                                                        style={styles.saveBtn}
                                                                    >
                                                                        Save
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={handleCancelEditCharge}
                                                                        disabled={chargeSaving}
                                                                        style={styles.cancelBtn}
                                                                    >
                                                                        Cancel
                                                                    </button>
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleStartEditCharge(item)}
                                                                        style={styles.viewDetailBtn}
                                                                    >
                                                                        Edit
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleDeleteCharge(item.id)}
                                                                        style={styles.deleteBtn}
                                                                    >
                                                                        Delete
                                                                    </button>
                                                                </>
                                                            )}
                                                        </div>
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

                {/* VIEW 5: MANAGE COSTS (`cost` table) */}
                {view === 'costs' && (
                    <div>
                        <div style={styles.listHeader}>
                            <div>
                                <h1 style={{ ...styles.title, fontSize: isMobile ? '22px' : '26px', marginBottom: '4px' }}>
                                    Manage Costs
                                </h1>
                                <p style={{ ...styles.subtitle, margin: 0 }}>
                                    Create, update, or remove operating costs in the <strong>cost</strong> table
                                </p>
                            </div>
                            <button
                                onClick={fetchCosts}
                                disabled={costsLoading}
                                style={styles.refreshButton}
                            >
                                {costsLoading ? 'Refreshing...' : 'Refresh'}
                            </button>
                        </div>

                        {costsSuccess && <div style={styles.successBox}>{costsSuccess}</div>}
                        {costsError && (
                            <div style={styles.errorBox}>
                                <strong>Error:</strong> {costsError}
                            </div>
                        )}

                        <div style={{ ...styles.card, padding: isMobile ? '16px' : '20px', marginBottom: '20px' }}>
                            <h3 style={{ margin: '0 0 12px', fontSize: '16px', color: '#111827' }}>Add New Cost</h3>
                            <form
                                onSubmit={handleAddCost}
                                style={{
                                    display: 'flex',
                                    gap: '10px',
                                    flexDirection: isMobile ? 'column' : 'row',
                                }}
                            >
                                <input
                                    type="text"
                                    value={newCostDesc}
                                    onChange={(e) => setNewCostDesc(e.target.value)}
                                    placeholder="Description (e.g. Companies House Filing Fee)"
                                    style={{ ...styles.input, flex: 2 }}
                                    disabled={costSaving}
                                />
                                <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={newCostCharge}
                                    onChange={(e) => setNewCostCharge(e.target.value)}
                                    placeholder="Cost (£)"
                                    style={{ ...styles.input, flex: 1 }}
                                    disabled={costSaving}
                                />
                                <button
                                    type="submit"
                                    disabled={costSaving}
                                    style={{
                                        ...styles.button,
                                        width: isMobile ? '100%' : 'auto',
                                        opacity: costSaving ? 0.6 : 1,
                                        cursor: costSaving ? 'not-allowed' : 'pointer',
                                    }}
                                >
                                    {costSaving ? 'Adding...' : 'Add Cost'}
                                </button>
                            </form>
                        </div>

                        {costsLoading ? (
                            <div style={styles.placeholder}>Loading costs...</div>
                        ) : costs.length === 0 ? (
                            <div style={styles.placeholder}>No costs configured yet.</div>
                        ) : (
                            <div style={styles.tableWrapper}>
                                <table style={styles.table}>
                                    <thead>
                                        <tr>
                                            <th style={styles.th}>ID</th>
                                            <th style={styles.th}>Description</th>
                                            <th style={styles.th}>Cost (£)</th>
                                            <th style={styles.th}>Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {costs.map((item) => {
                                            const isEditing = editingCostId === item.id;
                                            return (
                                                <tr key={item.id} style={styles.tr}>
                                                    <td style={styles.td}>{item.id}</td>
                                                    <td style={styles.td}>
                                                        {isEditing ? (
                                                            <input
                                                                type="text"
                                                                value={editCostDesc}
                                                                onChange={(e) => setEditCostDesc(e.target.value)}
                                                                style={styles.inlineInput}
                                                            />
                                                        ) : (
                                                            <strong>{item.description}</strong>
                                                        )}
                                                    </td>
                                                    <td style={styles.td}>
                                                        {isEditing ? (
                                                            <input
                                                                type="number"
                                                                step="0.01"
                                                                min="0"
                                                                value={editCostCharge}
                                                                onChange={(e) => setEditCostCharge(e.target.value)}
                                                                style={{ ...styles.inlineInput, width: '110px' }}
                                                            />
                                                        ) : (
                                                            formatCurrency(item.charge)
                                                        )}
                                                    </td>
                                                    <td style={styles.td}>
                                                        <div style={{ display: 'flex', gap: '8px' }}>
                                                            {isEditing ? (
                                                                <>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleSaveEditCost(item.id)}
                                                                        disabled={costSaving}
                                                                        style={styles.saveBtn}
                                                                    >
                                                                        Save
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={handleCancelEditCost}
                                                                        disabled={costSaving}
                                                                        style={styles.cancelBtn}
                                                                    >
                                                                        Cancel
                                                                    </button>
                                                                </>
                                                            ) : (
                                                                <>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleStartEditCost(item)}
                                                                        style={styles.viewDetailBtn}
                                                                    >
                                                                        Edit
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleDeleteCost(item.id)}
                                                                        style={styles.deleteBtn}
                                                                    >
                                                                        Delete
                                                                    </button>
                                                                </>
                                                            )}
                                                        </div>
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
            </main>
        </div>
    );
}

const styles = {
    pageWrapper: {
        minHeight: '100vh',
        backgroundColor: '#f8fafc',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        color: '#111827',
    },
    loginWrapper: {
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#f1f5f9',
        padding: '16px',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    },
    loginCard: {
        width: '100%',
        maxWidth: '400px',
        backgroundColor: '#ffffff',
        borderRadius: '12px',
        padding: '32px',
        boxShadow: '0 4px 16px rgba(0, 0, 0, 0.08)',
        border: '1px solid #e2e8f0',
        textAlign: 'center',
    },
    loginLogo: {
        height: '64px',
        width: 'auto',
        marginBottom: '16px',
        borderRadius: '8px',
    },
    loginTitle: {
        margin: '0 0 6px',
        fontSize: '22px',
        fontWeight: '700',
        color: '#0f172a',
    },
    loginSubtitle: {
        margin: '0 0 24px',
        fontSize: '14px',
        color: '#64748b',
    },
    loginForm: {
        display: 'flex',
        flexDirection: 'column',
        gap: '16px',
        textAlign: 'left',
    },
    inputGroup: {
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
    },
    label: {
        fontSize: '13px',
        fontWeight: '600',
        color: '#334155',
    },
    loginInput: {
        padding: '11px 14px',
        fontSize: '15px',
        border: '1px solid #cbd5e1',
        borderRadius: '8px',
        outline: 'none',
    },
    loginError: {
        padding: '10px 12px',
        backgroundColor: '#fef2f2',
        border: '1px solid #fecaca',
        color: '#b91c1c',
        borderRadius: '8px',
        fontSize: '13px',
    },
    loginButton: {
        marginTop: '4px',
        padding: '12px',
        fontSize: '15px',
        fontWeight: '600',
        backgroundColor: '#2563eb',
        color: '#ffffff',
        border: 'none',
        borderRadius: '8px',
        cursor: 'pointer',
    },
    navbar: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        backgroundColor: '#ffffff',
        borderBottom: '1px solid #e2e8f0',
        position: 'sticky',
        top: 0,
        zIndex: 30,
    },
    navLeft: {
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
    },
    navLogo: {
        width: 'auto',
        cursor: 'pointer',
        borderRadius: '6px',
    },
    navBrand: {
        fontWeight: '700',
        color: '#0f172a',
    },
    navLinks: {
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
    },
    navButton: {
        padding: '8px 14px',
        fontSize: '14px',
        fontWeight: '500',
        backgroundColor: 'transparent',
        color: '#475569',
        border: '1px solid transparent',
        borderRadius: '8px',
        cursor: 'pointer',
    },
    navButtonActive: {
        backgroundColor: '#eff6ff',
        color: '#1d4ed8',
        borderColor: '#bfdbfe',
        fontWeight: '600',
    },
    logoutButton: {
        marginLeft: '8px',
        padding: '8px 14px',
        fontSize: '14px',
        fontWeight: '500',
        backgroundColor: '#fee2e2',
        color: '#991b1b',
        border: '1px solid #fecaca',
        borderRadius: '8px',
        cursor: 'pointer',
    },
    hamburgerButton: {
        padding: '8px 12px',
        fontSize: '20px',
        backgroundColor: '#f1f5f9',
        border: '1px solid #cbd5e1',
        borderRadius: '8px',
        cursor: 'pointer',
    },
    mobileDrawer: {
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        padding: '12px 16px',
        backgroundColor: '#ffffff',
        borderBottom: '1px solid #e2e8f0',
    },
    mobileNavButton: {
        padding: '10px 14px',
        fontSize: '15px',
        textAlign: 'left',
        backgroundColor: 'transparent',
        color: '#334155',
        border: '1px solid transparent',
        borderRadius: '8px',
        cursor: 'pointer',
    },
    mobileLogoutButton: {
        padding: '10px 14px',
        fontSize: '15px',
        textAlign: 'left',
        backgroundColor: '#fee2e2',
        color: '#991b1b',
        border: '1px solid #fecaca',
        borderRadius: '8px',
        cursor: 'pointer',
    },
    container: {
        maxWidth: '1060px',
        margin: '0 auto',
    },
    statsBar: {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
        gap: '14px',
        marginBottom: '28px',
    },
    statCard: {
        backgroundColor: '#ffffff',
        border: '1px solid #e2e8f0',
        borderRadius: '10px',
        padding: '16px 18px',
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
    },
    statLabel: {
        fontSize: '12px',
        fontWeight: '600',
        textTransform: 'uppercase',
        letterSpacing: '0.04em',
        color: '#64748b',
    },
    statValue: {
        fontSize: '22px',
        fontWeight: '700',
        color: '#0f172a',
    },
    header: {
        marginBottom: '20px',
    },
    title: {
        fontWeight: '700',
        margin: '0 0 8px',
        color: '#0f172a',
    },
    subtitle: {
        fontSize: '15px',
        color: '#64748b',
        margin: 0,
    },
    form: {
        display: 'flex',
        gap: '10px',
        marginBottom: '20px',
    },
    input: {
        flex: 1,
        padding: '12px 16px',
        fontSize: '15px',
        border: '1px solid #cbd5e1',
        borderRadius: '8px',
        outline: 'none',
        backgroundColor: '#ffffff',
    },
    inlineInput: {
        padding: '6px 10px',
        fontSize: '14px',
        border: '1px solid #cbd5e1',
        borderRadius: '6px',
        width: '100%',
    },
    button: {
        padding: '12px 24px',
        fontSize: '15px',
        fontWeight: '600',
        backgroundColor: '#2563eb',
        color: '#ffffff',
        border: 'none',
        borderRadius: '8px',
    },
    errorBox: {
        padding: '14px 16px',
        backgroundColor: '#fef2f2',
        border: '1px solid #fecaca',
        color: '#991b1b',
        borderRadius: '8px',
        marginBottom: '20px',
        fontSize: '14px',
    },
    infoBox: {
        padding: '12px 16px',
        backgroundColor: '#eff6ff',
        border: '1px solid #bfdbfe',
        color: '#1e40af',
        borderRadius: '8px',
        marginBottom: '16px',
        fontSize: '14px',
    },
    successBox: {
        padding: '12px 16px',
        backgroundColor: '#ecfdf5',
        border: '1px solid #a7f3d0',
        color: '#065f46',
        borderRadius: '8px',
        marginBottom: '16px',
        fontSize: '14px',
    },
    card: {
        backgroundColor: '#ffffff',
        border: '1px solid #e2e8f0',
        borderRadius: '12px',
        boxShadow: '0 2px 8px rgba(0, 0, 0, 0.05)',
    },
    cardHeader: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        gap: '12px',
        marginBottom: '6px',
    },
    companyName: {
        margin: 0,
        fontWeight: '700',
        color: '#0f172a',
    },
    badge: {
        padding: '4px 10px',
        borderRadius: '9999px',
        fontSize: '12px',
        fontWeight: '700',
        whiteSpace: 'nowrap',
    },
    companyMeta: {
        margin: '0 0 20px',
        fontSize: '14px',
        color: '#475569',
    },
    highlightBox: {
        padding: '18px 20px',
        borderRadius: '10px',
        border: '1px solid',
        marginBottom: '20px',
    },
    highlightLabel: {
        fontSize: '12px',
        fontWeight: '700',
        letterSpacing: '0.05em',
        color: '#475569',
        marginBottom: '6px',
    },
    highlightDate: {
        fontWeight: '800',
        marginBottom: '10px',
    },
    subDetails: {
        display: 'flex',
        flexWrap: 'wrap',
        gap: '16px',
        fontSize: '13px',
        color: '#334155',
    },
    neutralBox: {
        padding: '14px 16px',
        backgroundColor: '#f1f5f9',
        borderRadius: '8px',
        color: '#475569',
        fontSize: '14px',
        marginBottom: '20px',
    },
    detailsSection: {
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        borderTop: '1px solid #e2e8f0',
        paddingTop: '16px',
        fontSize: '14px',
    },
    detailRow: {
        display: 'flex',
        gap: '8px',
        flexWrap: 'wrap',
    },
    detailLabel: {
        fontWeight: '600',
        color: '#475569',
        minWidth: '170px',
    },
    placeholder: {
        padding: '40px 20px',
        textAlign: 'center',
        backgroundColor: '#ffffff',
        border: '1px dashed #cbd5e1',
        borderRadius: '10px',
        color: '#64748b',
        fontSize: '15px',
    },
    listHeader: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        flexWrap: 'wrap',
        gap: '14px',
        marginBottom: '20px',
    },
    refreshButton: {
        padding: '9px 16px',
        fontSize: '14px',
        fontWeight: '600',
        backgroundColor: '#ffffff',
        color: '#334155',
        border: '1px solid #cbd5e1',
        borderRadius: '8px',
        cursor: 'pointer',
    },
    exportButton: {
        padding: '9px 16px',
        fontSize: '14px',
        fontWeight: '600',
        backgroundColor: '#059669',
        color: '#ffffff',
        border: 'none',
        borderRadius: '8px',
    },
    backButton: {
        padding: '8px 14px',
        fontSize: '14px',
        fontWeight: '600',
        backgroundColor: '#f1f5f9',
        color: '#334155',
        border: '1px solid #cbd5e1',
        borderRadius: '8px',
        cursor: 'pointer',
    },
    tableWrapper: {
        overflowX: 'auto',
        backgroundColor: '#ffffff',
        border: '1px solid #e2e8f0',
        borderRadius: '10px',
        boxShadow: '0 1px 4px rgba(0, 0, 0, 0.04)',
    },
    table: {
        width: '100%',
        borderCollapse: 'collapse',
        fontSize: '14px',
        textAlign: 'left',
    },
    th: {
        padding: '12px 14px',
        backgroundColor: '#f8fafc',
        borderBottom: '1px solid #e2e8f0',
        fontWeight: '600',
        color: '#475569',
        whiteSpace: 'nowrap',
    },
    tr: {
        borderBottom: '1px solid #f1f5f9',
    },
    td: {
        padding: '12px 14px',
        color: '#1e293b',
        verticalAlign: 'middle',
    },
    viewDetailBtn: {
        padding: '6px 12px',
        fontSize: '13px',
        fontWeight: '600',
        backgroundColor: '#eff6ff',
        color: '#1d4ed8',
        border: '1px solid #bfdbfe',
        borderRadius: '6px',
        cursor: 'pointer',
        whiteSpace: 'nowrap',
    },
    saveBtn: {
        padding: '6px 12px',
        fontSize: '13px',
        fontWeight: '600',
        backgroundColor: '#059669',
        color: '#ffffff',
        border: 'none',
        borderRadius: '6px',
        cursor: 'pointer',
    },
    cancelBtn: {
        padding: '6px 12px',
        fontSize: '13px',
        fontWeight: '600',
        backgroundColor: '#f1f5f9',
        color: '#475569',
        border: '1px solid #cbd5e1',
        borderRadius: '6px',
        cursor: 'pointer',
    },
    deleteBtn: {
        padding: '6px 12px',
        fontSize: '13px',
        fontWeight: '600',
        backgroundColor: '#fef2f2',
        color: '#dc2626',
        border: '1px solid #fecaca',
        borderRadius: '6px',
        cursor: 'pointer',
    },
    pagination: {
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        gap: '16px',
        marginTop: '20px',
    },
    pageButton: {
        padding: '8px 16px',
        fontSize: '14px',
        fontWeight: '600',
        backgroundColor: '#ffffff',
        color: '#334155',
        border: '1px solid #cbd5e1',
        borderRadius: '8px',
    },
    pageInfo: {
        fontSize: '14px',
        fontWeight: '600',
        color: '#475569',
    },
};

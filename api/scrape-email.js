// api/scrape-email.js
import { createClient } from '@supabase/supabase-js';

export const config = {
    maxDuration: 30,
};

const TOTAL_BUDGET_MS = process.env.VERCEL ? 9000 : 20000;
const DB_RESERVE_MS = 1000;
const MAX_HTML_BYTES = 1_500_000;

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

const IGNORED_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.css', '.js', '.woff', '.ttf'];
const IGNORED_DOMAINS = [
    'example.com',
    'sentry.io',
    'wixpress.com',
    'googleapis.com',
    'schema.org',
    'w3.org',
    'duckduckgo.com',
    'google.com',
    'gstatic.com',
    'bing.com',
    'microsoft.com',
];

const DIRECTORY_BLOCKLIST = [
    'companieshouse.gov.uk',
    'company-information.service.gov.uk',
    'endole.co.uk',
    'companiesintheuk.co.uk',
    'companycheck.co.uk',
    'pomanda.com',
    'linkedin.com',
    'facebook.com',
    'instagram.com',
    'twitter.com',
    'x.com',
    'youtube.com',
    'yell.com',
    'checkatrade.com',
    'trustpilot.com',
    'dnb.com',
    'bloomberg.com',
    'wikipedia.org',
    'play.google.com',
    'apps.apple.com',
];

const FALLBACK_SCRAPE_BLOCKLIST = [
    'companieshouse.gov.uk',
    'company-information.service.gov.uk',
    'linkedin.com',
    'facebook.com',
    'instagram.com',
    'twitter.com',
    'x.com',
    'youtube.com',
];

function createBudget(totalMs = TOTAL_BUDGET_MS) {
    const deadline = Date.now() + totalMs;
    return {
        remaining: (reserveMs = 0) => Math.max(0, deadline - Date.now() - reserveMs),
        cap: (maxMs, reserveMs = 0) => Math.min(maxMs, Math.max(0, deadline - Date.now() - reserveMs)),
    };
}

function cleanSearchName(name) {
    return (name || '')
        .replace(/["'\u201c\u201d\u2018\u2019]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function getCoreCompanyName(name) {
    return cleanSearchName(name)
        .replace(/\b(limited|ltd|llp|plc|uk|inc|corp)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

function getQueryParams(req) {
    if (req.query && typeof req.query === 'object') {
        return req.query;
    }
    const url = new URL(req.url || '', `http://${req.headers?.host || 'localhost'}`);
    return Object.fromEntries(url.searchParams.entries());
}

async function getRequestBody(req) {
    if (req.body && typeof req.body === 'object') {
        return req.body;
    }
    if (typeof req.body === 'string') {
        try {
            return JSON.parse(req.body);
        } catch {
            return {};
        }
    }
    if (req.readableEnded) {
        return {};
    }

    return new Promise((resolve) => {
        let raw = '';
        const timer = setTimeout(() => resolve({}), 2000);
        const finish = (val) => {
            clearTimeout(timer);
            resolve(val);
        };

        req.on('data', (chunk) => {
            raw += chunk;
        });
        req.on('end', () => {
            if (!raw) return finish({});
            try {
                finish(JSON.parse(raw));
            } catch {
                finish({});
            }
        });
        req.on('error', () => finish({}));
    });
}

function getSupabase() {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const key =
        process.env.SUPABASE_SERVICE_ROLE_KEY ||
        process.env.SUPABASE_ANON_KEY ||
        process.env.VITE_SUPABASE_ANON_KEY;

    if (!url || !key) {
        throw new Error('Missing Supabase environment variables (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY).');
    }
    return createClient(url, key);
}

function isValidBusinessEmail(email) {
    if (!email || email.length > 100) return false;
    if (IGNORED_EXTENSIONS.some((ext) => email.endsWith(ext))) return false;
    const parts = email.split('@');
    if (parts.length !== 2) return false;
    const [local, domain] = parts;
    if (!local || !domain || !domain.includes('.')) return false;
    if (IGNORED_DOMAINS.some((d) => domain.includes(d))) return false;
    return true;
}

function extractCleanEmails(text) {
    if (!text) return [];
    const found = new Set();

    const mailtoMatches = text.matchAll(/href=["']mailto:([^"'?]+)/gi);
    for (const match of mailtoMatches) {
        try {
            const email = decodeURIComponent(match[1]).trim().toLowerCase();
            if (isValidBusinessEmail(email)) found.add(email);
        } catch {
            // Ignore malformed URI encodings
        }
    }

    const textMatches = text.match(EMAIL_REGEX) || [];
    for (const raw of textMatches) {
        const email = raw.trim().toLowerCase();
        if (isValidBusinessEmail(email)) found.add(email);
    }

    return Array.from(found);
}

async function fetchJson(url, options = {}, timeoutMs = 3000) {
    if (timeoutMs <= 200) return null;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const res = await fetch(url, { ...options, signal: controller.signal });
        if (!res.ok) return null;
        return await res.json();
    } catch {
        return null;
    } finally {
        clearTimeout(timeout);
    }
}

async function fetchHtml(url, timeoutMs = 4500) {
    if (timeoutMs <= 300) return '';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const res = await fetch(url, {
            signal: controller.signal,
            redirect: 'follow',
            headers: {
                'User-Agent':
                    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'en-GB,en;q=0.9',
            },
        });

        if (!res.ok) return '';
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('text/html')) return '';

        const text = await res.text();
        return text.length > MAX_HTML_BYTES ? text.slice(0, MAX_HTML_BYTES) : text;
    } catch {
        return '';
    } finally {
        clearTimeout(timeout);
    }
}

async function resolveCompanyFromCompaniesHouse(query, budget) {
    const apiKey = process.env.COMPANIES_HOUSE_API_KEY || process.env.VITE_COMPANIES_HOUSE_API_KEY;
    const cleanQuery = query.trim();
    if (!apiKey) return { companyName: cleanQuery, companyNumber: null };

    const auth = Buffer.from(`${apiKey}:`).toString('base64');
    const headers = { Authorization: `Basic ${auth}` };

    if (/^([A-Z]{2}\d{6}|\d{8})$/i.test(cleanQuery)) {
        const company = await fetchJson(
            `https://api.company-information.service.gov.uk/company/${encodeURIComponent(cleanQuery.toUpperCase())}`,
            { headers },
            budget.cap(2500, DB_RESERVE_MS)
        );
        if (company) {
            return {
                companyName: company.company_name || cleanQuery,
                companyNumber: company.company_number || cleanQuery.toUpperCase(),
            };
        }
    }

    const data = await fetchJson(
        `https://api.company-information.service.gov.uk/search/companies?q=${encodeURIComponent(cleanSearchName(cleanQuery))}&items_per_page=1`,
        { headers },
        budget.cap(2500, DB_RESERVE_MS)
    );
    const item = data?.items?.[0];
    if (!item) return { companyName: cleanQuery, companyNumber: null };

    return {
        companyName: item.title,
        companyNumber: item.company_number,
    };
}

function isAllowedCompanyDomain(urlString) {
    try {
        const parsed = new URL(urlString);
        if (!['http:', 'https:'].includes(parsed.protocol)) return null;
        const host = parsed.hostname.toLowerCase();
        if (DIRECTORY_BLOCKLIST.some((blocked) => host === blocked || host.endsWith(`.${blocked}`))) {
            return null;
        }
        return `${parsed.protocol}//${parsed.hostname}`;
    } catch {
        return null;
    }
}

function isScrapableFallbackUrl(urlString) {
    try {
        const parsed = new URL(urlString);
        if (!['http:', 'https:'].includes(parsed.protocol)) return false;
        const host = parsed.hostname.toLowerCase();
        return !FALLBACK_SCRAPE_BLOCKLIST.some((blocked) => host === blocked || host.endsWith(`.${blocked}`));
    } catch {
        return false;
    }
}

async function searchViaSerper(searchQuery, budget) {
    const serperKey = process.env.SERPER_API_KEY || process.env.VITE_SERPER_API_KEY;
    if (!serperKey) return null;

    const data = await fetchJson(
        'https://google.serper.dev/search',
        {
            method: 'POST',
            headers: {
                'X-API-KEY': serperKey,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                q: searchQuery,
                gl: 'uk',
                num: 8,
            }),
        },
        budget.cap(3000, DB_RESERVE_MS)
    );

    if (!data) return { provider: 'serper', website: null, snippetEmails: [], resultUrls: [] };

    let website = null;
    const snippetEmails = new Set();
    const resultUrls = [];

    if (data.knowledgeGraph) {
        extractCleanEmails(JSON.stringify(data.knowledgeGraph)).forEach((e) => snippetEmails.add(e));
    }

    for (const result of data.organic || []) {
        if (result.link) {
            if (!website) {
                const validBase = isAllowedCompanyDomain(result.link);
                if (validBase) website = validBase;
            }
            if (isScrapableFallbackUrl(result.link)) {
                resultUrls.push(result.link);
            }
        }
        const combinedText = `${result.title || ''} ${result.snippet || ''}`;
        extractCleanEmails(combinedText).forEach((e) => snippetEmails.add(e));
    }

    return { provider: 'serper', website, snippetEmails: Array.from(snippetEmails), resultUrls };
}

async function searchViaDuckDuckGoHtml(searchQuery, budget) {
    const timeoutMs = budget.cap(4500, DB_RESERVE_MS);
    if (timeoutMs < 800) return { provider: 'ddg_html', website: null, snippetEmails: [], resultUrls: [] };

    const encoded = encodeURIComponent(searchQuery);
    const html = await fetchHtml(`https://html.duckduckgo.com/html/?q=${encoded}`, timeoutMs);
    if (!html) return { provider: 'ddg_html', website: null, snippetEmails: [], resultUrls: [] };

    let website = null;
    const snippetEmails = new Set(extractCleanEmails(html));
    const resultUrls = [];

    const linkMatches = html.matchAll(/uddg=([^&"']+)/g);
    for (const match of linkMatches) {
        try {
            const decodedUrl = decodeURIComponent(match[1]);
            if (!website) {
                const validBase = isAllowedCompanyDomain(decodedUrl);
                if (validBase) website = validBase;
            }
            if (isScrapableFallbackUrl(decodedUrl) && !resultUrls.includes(decodedUrl)) {
                resultUrls.push(decodedUrl);
            }
        } catch {
            // Skip malformed URL
        }
    }

    const hrefMatches = html.matchAll(/class="result__url"[^>]*href="([^"]+)"/g);
    for (const match of hrefMatches) {
        let rawUrl = match[1].trim();
        if (rawUrl.startsWith('//')) rawUrl = `https:${rawUrl}`;
        if (!website) {
            const validBase = isAllowedCompanyDomain(rawUrl);
            if (validBase) website = validBase;
        }
        if (isScrapableFallbackUrl(rawUrl) && !resultUrls.includes(rawUrl)) {
            resultUrls.push(rawUrl);
        }
    }

    return { provider: 'ddg_html', website, snippetEmails: Array.from(snippetEmails), resultUrls };
}

async function runSearch(searchQuery, budget) {
    const serperRes = await searchViaSerper(searchQuery, budget);
    if (serperRes && (serperRes.website || serperRes.snippetEmails.length > 0 || serperRes.resultUrls.length > 0)) {
        return serperRes;
    }

    return await searchViaDuckDuckGoHtml(searchQuery, budget);
}

async function searchGooglePlayForEmail(companyName, budget, reserveMs = 0) {
    const searchTimeout = budget.cap(2500, reserveMs);
    if (searchTimeout < 600) return { emails: [], matchedUrl: null };

    const coreName = getCoreCompanyName(companyName);
    if (coreName.length < 3) return { emails: [], matchedUrl: null };

    const searchUrl = `https://play.google.com/store/search?q=${encodeURIComponent(cleanSearchName(companyName))}&c=apps&gl=GB&hl=en_GB`;
    const searchHtml = await fetchHtml(searchUrl, searchTimeout);
    if (!searchHtml) return { emails: [], matchedUrl: null };

    const appIds = [];
    const matches = searchHtml.matchAll(/\/store\/apps\/details\?id=([a-zA-Z0-9._]+)/g);
    for (const match of matches) {
        const id = match[1];
        if (!appIds.includes(id)) appIds.push(id);
        if (appIds.length >= 3) break;
    }

    if (appIds.length === 0) return { emails: [], matchedUrl: null };

    const pageTimeout = budget.cap(2500, reserveMs);
    if (pageTimeout < 600) return { emails: [], matchedUrl: null };

    const foundEmails = new Set();
    let matchedUrl = null;

    await Promise.all(
        appIds.map(async (id) => {
            const appUrl = `https://play.google.com/store/apps/details?id=${encodeURIComponent(id)}&gl=GB&hl=en_GB`;
            const appHtml = await fetchHtml(appUrl, pageTimeout);
            if (!appHtml) return;

            if (appHtml.toLowerCase().includes(coreName)) {
                const emails = extractCleanEmails(appHtml);
                if (emails.length > 0) {
                    matchedUrl = matchedUrl || appUrl;
                    emails.forEach((e) => foundEmails.add(e));
                }
            }
        })
    );

    return { emails: Array.from(foundEmails), matchedUrl };
}

async function scrapeUrls(urls, timeoutMs) {
    const emails = new Set();
    if (timeoutMs < 400 || urls.length === 0) return emails;

    await Promise.all(
        urls.map(async (url) => {
            const html = await fetchHtml(url, timeoutMs);
            if (html) {
                extractCleanEmails(html).forEach((email) => emails.add(email));
            }
        })
    );
    return emails;
}

export default async function handler(req, res) {
    // 1. GET: Fetch a page of companies from Supabase
    if (req.method === 'GET') {
        try {
            const supabase = getSupabase();
            const queryParams = getQueryParams(req);
            const offset = Math.max(0, parseInt(queryParams.offset, 10) || 0);
            const limit = Math.min(1000, Math.max(1, parseInt(queryParams.limit, 10) || 100));
            const onlyMissing = queryParams.onlyMissing !== 'false';

            let dbQuery = supabase
                .from('companies')
                .select('id, company_number, company_name, email', { count: 'exact' })
                .order('id', { ascending: true })
                .range(offset, offset + limit - 1);

            if (onlyMissing) {
                dbQuery = dbQuery.is('email', null);
            }

            const { data, count, error } = await dbQuery;
            if (error) return res.status(500).json({ error: error.message });

            return res.status(200).json({
                companies: data || [],
                totalCount: count || 0,
                offset,
                limit,
            });
        } catch (err) {
            return res.status(500).json({ error: err.message || 'Failed to read companies from Supabase.' });
        }
    }

    // 2. POST: Scrape emails for a single company (and optionally save to Supabase)
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    const budget = createBudget(TOTAL_BUDGET_MS);
    const body = await getRequestBody(req);
    const { query, websiteUrl, companyId, companyName, companyNumber, saveToDb } = body;

    if (!query && !websiteUrl && !companyName) {
        return res.status(400).json({ error: 'Provide a company name, company number, or website URL.' });
    }

    try {
        const chInfo = companyName
            ? { companyName: companyName.trim(), companyNumber: companyNumber || null }
            : query
                ? await resolveCompanyFromCompaniesHouse(query.trim(), budget)
                : { companyName: '', companyNumber: null };

        const safeName = cleanSearchName(chInfo.companyName || query);
        let rawUrl = websiteUrl ? websiteUrl.trim() : null;
        if (rawUrl && !/^https?:\/\//i.test(rawUrl)) {
            rawUrl = `https://${rawUrl}`;
        }

        const allEmails = new Set();
        const fallbackUrls = new Set();
        const scrapedUrls = [];
        let searchProvider = 'none';
        let playStoreUrl = null;
        const reserve = saveToDb && companyId ? DB_RESERVE_MS : 0;

        // 1. Primary web search (restored original "UK official website" query)
        if (!rawUrl && safeName) {
            const primarySearch = await runSearch(`${safeName} UK official website`, budget);
            searchProvider = primarySearch.provider;
            rawUrl = primarySearch.website;
            primarySearch.snippetEmails.forEach((email) => allEmails.add(email));
            primarySearch.resultUrls.slice(0, 4).forEach((u) => fallbackUrls.add(u));
        }

        let origin = null;
        if (rawUrl) {
            try {
                origin = new URL(rawUrl).origin;
            } catch {
                origin = null;
            }
        }

        // 2. Scrape official website if found
        if (origin) {
            const primaryUrls = Array.from(new Set([rawUrl, origin, `${origin}/contact`, `${origin}/contact-us`]));
            scrapedUrls.push(...primaryUrls);
            const primaryEmails = await scrapeUrls(primaryUrls, budget.cap(3500, reserve));
            primaryEmails.forEach((email) => allEmails.add(email));

            if (allEmails.size === 0 && budget.remaining(reserve) > 800) {
                const secondaryUrls = [`${origin}/about`, `${origin}/about-us`, `${origin}/privacy-policy`, `${origin}/terms`];
                scrapedUrls.push(...secondaryUrls);
                const secondaryEmails = await scrapeUrls(secondaryUrls, budget.cap(2500, reserve));
                secondaryEmails.forEach((email) => allEmails.add(email));
            }
        }

        // 3. Fallback A: Direct Google Play Store lookup
        if (allEmails.size === 0 && safeName && budget.remaining(reserve) > 1200) {
            const playRes = await searchGooglePlayForEmail(safeName, budget, reserve);
            playRes.emails.forEach((email) => allEmails.add(email));
            if (playRes.matchedUrl) {
                playStoreUrl = playRes.matchedUrl;
                scrapedUrls.push(playRes.matchedUrl);
            }
        }

        // 4. Fallback B: Scrape top fallback listing URLs from web search
        if (allEmails.size === 0 && fallbackUrls.size > 0 && budget.remaining(reserve) > 800) {
            const urlsToScrape = Array.from(fallbackUrls).slice(0, 3);
            scrapedUrls.push(...urlsToScrape);
            const pageEmails = await scrapeUrls(urlsToScrape, budget.cap(2500, reserve));
            pageEmails.forEach((email) => allEmails.add(email));
        }

        const emailList = Array.from(allEmails);

        if (saveToDb && companyId && emailList.length > 0) {
            const supabase = getSupabase();
            await supabase
                .from('companies')
                .update({ email: emailList.join(', ') })
                .eq('id', companyId);
        }

        return res.status(200).json({
            companyId: companyId || null,
            companyName: chInfo.companyName || query,
            companyNumber: chInfo.companyNumber,
            website: origin || playStoreUrl,
            emails: emailList,
            source: origin ? 'website' : playStoreUrl ? 'google_play' : emailList.length > 0 ? 'listing_or_snippet' : 'none',
            debug: {
                serperConfigured: Boolean(process.env.SERPER_API_KEY || process.env.VITE_SERPER_API_KEY),
                chConfigured: Boolean(process.env.COMPANIES_HOUSE_API_KEY || process.env.VITE_COMPANIES_HOUSE_API_KEY),
                searchProvider,
                fallbackUrlsFound: Array.from(fallbackUrls),
                scrapedUrls,
            },
            ...(emailList.length === 0 && !origin && !playStoreUrl
                ? { message: 'No official website or public email found.' }
                : {}),
        });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Failed to scrape company emails.' });
    }
}
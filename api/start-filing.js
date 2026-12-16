<<<<<<< HEAD
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY;

const chApiKey = process.env.COMPANIES_HOUSE_API_KEY;

export default async function handler(req, res) {
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const { companyInput, email } = req.body || {};
        const cleanInput = String(companyInput || '').trim();
        const cleanEmail = String(email || '').trim();

        if (!cleanInput || !cleanEmail) {
            return res.status(400).json({ error: 'Company number/name and email are required.' });
        }

        let companyNumber = cleanInput.toUpperCase();

        // If the user typed a company name instead of an 8-character company number,
        // look up the company number via Companies House Search API (if key is set).
        const isLikelyCompanyNumber = /^[A-Z0-9]{6,8}$/.test(companyNumber) && /\d/.test(companyNumber);

        if (isLikelyCompanyNumber) {
            // Pad pure numeric UK company numbers to 8 digits (e.g. 1234567 -> 01234567)
            if (/^\d+$/.test(companyNumber)) {
                companyNumber = companyNumber.padStart(8, '0');
            }
        } else if (chApiKey) {
            const authHeader = 'Basic ' + Buffer.from(`${chApiKey}:`).toString('base64');
            const searchUrl = `https://api.company-information.service.gov.uk/search/companies?q=${encodeURIComponent(cleanInput)}&items_per_page=1`;
            const chRes = await fetch(searchUrl, {
                headers: { Authorization: authHeader },
            });

            if (chRes.ok) {
                const chData = await chRes.json();
                if (chData.items && chData.items.length > 0 && chData.items[0].company_number) {
                    companyNumber = chData.items[0].company_number.toUpperCase();
                } else {
                    return res.status(404).json({
                        error: `No UK company found matching "${cleanInput}". Try entering the 8-digit Companies House number.`,
                    });
                }
            }
        }

        if (!supabaseUrl || !supabaseKey) {
            return res.status(500).json({ error: 'Supabase environment variables are not configured on Vercel.' });
        }

        const supabase = createClient(supabaseUrl, supabaseKey);

        // Check if this company_number + email row already exists in `users`
        const { data: existingUser, error: selectError } = await supabase
            .from('users')
            .select('id')
            .eq('company_number', companyNumber)
            .ilike('email', cleanEmail)
            .maybeSingle();

        if (selectError) {
            console.error('Supabase select error:', selectError);
            return res.status(500).json({ error: selectError.message });
        }

        if (!existingUser) {
            const { error: insertError } = await supabase
                .from('users')
                .insert([{ company_number: companyNumber, email: cleanEmail }]);

            if (insertError) {
                console.error('Supabase insert error:', insertError);
                return res.status(500).json({ error: insertError.message });
            }
        }

        const redirectUrl = `https://www.companyfiling.online/client?company_number=${encodeURIComponent(companyNumber)}&email=${encodeURIComponent(cleanEmail)}`;

        return res.status(200).json({
            success: true,
            company_number: companyNumber,
            email: cleanEmail,
            redirectUrl,
        });
    } catch (err) {
        console.error('start-filing API error:', err);
        return res.status(500).json({ error: err.message || 'Internal server error' });
    }
=======
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY;

const chApiKey = process.env.COMPANIES_HOUSE_API_KEY;

export default async function handler(req, res) {
    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const { companyInput, email } = req.body || {};
        const cleanInput = String(companyInput || '').trim();
        const cleanEmail = String(email || '').trim();

        if (!cleanInput || !cleanEmail) {
            return res.status(400).json({ error: 'Company number/name and email are required.' });
        }

        let companyNumber = cleanInput.toUpperCase();

        // If the user typed a company name instead of an 8-character company number,
        // look up the company number via Companies House Search API (if key is set).
        const isLikelyCompanyNumber = /^[A-Z0-9]{6,8}$/.test(companyNumber) && /\d/.test(companyNumber);

        if (isLikelyCompanyNumber) {
            // Pad pure numeric UK company numbers to 8 digits (e.g. 1234567 -> 01234567)
            if (/^\d+$/.test(companyNumber)) {
                companyNumber = companyNumber.padStart(8, '0');
            }
        } else if (chApiKey) {
            const authHeader = 'Basic ' + Buffer.from(`${chApiKey}:`).toString('base64');
            const searchUrl = `https://api.company-information.service.gov.uk/search/companies?q=${encodeURIComponent(cleanInput)}&items_per_page=1`;
            const chRes = await fetch(searchUrl, {
                headers: { Authorization: authHeader },
            });

            if (chRes.ok) {
                const chData = await chRes.json();
                if (chData.items && chData.items.length > 0 && chData.items[0].company_number) {
                    companyNumber = chData.items[0].company_number.toUpperCase();
                } else {
                    return res.status(404).json({
                        error: `No UK company found matching "${cleanInput}". Try entering the 8-digit Companies House number.`,
                    });
                }
            }
        }

        if (!supabaseUrl || !supabaseKey) {
            return res.status(500).json({ error: 'Supabase environment variables are not configured on Vercel.' });
        }

        const supabase = createClient(supabaseUrl, supabaseKey);

        // Check if this company_number + email row already exists in `users`
        const { data: existingUser, error: selectError } = await supabase
            .from('users')
            .select('id')
            .eq('company_number', companyNumber)
            .ilike('email', cleanEmail)
            .maybeSingle();

        if (selectError) {
            console.error('Supabase select error:', selectError);
            return res.status(500).json({ error: selectError.message });
        }

        if (!existingUser) {
            const { error: insertError } = await supabase
                .from('users')
                .insert([{ company_number: companyNumber, email: cleanEmail }]);

            if (insertError) {
                console.error('Supabase insert error:', insertError);
                return res.status(500).json({ error: insertError.message });
            }
        }

        const redirectUrl = `https://www.companyfiling.online/client?company_number=${encodeURIComponent(companyNumber)}&email=${encodeURIComponent(cleanEmail)}`;

        return res.status(200).json({
            success: true,
            company_number: companyNumber,
            email: cleanEmail,
            redirectUrl,
        });
    } catch (err) {
        console.error('start-filing API error:', err);
        return res.status(500).json({ error: err.message || 'Internal server error' });
    }
>>>>>>> bacf501 (Add ClientApp portal routing and Stripe CSP headers)
}
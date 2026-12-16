<<<<<<< HEAD
export default async function handler(req, res) {
    if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const { companyId, directorName, email, plan, notes } = req.body || {};

        if (!companyId || !directorName || !email) {
            return res.status(400).json({
                error: 'Company name/number, director name, and email address are required.',
            });
        }

        const resendApiKey = process.env.RESEND_API_KEY;
        if (!resendApiKey) {
            return res.status(500).json({
                error: 'Email service is not configured yet (missing RESEND_API_KEY on Vercel).',
            });
        }

        // Optional: Look up live CS01 due date from Companies House REST API
        let resolvedCompanyName = companyId.trim();
        let resolvedCompanyNumber = '';
        let nextCs01Due = '';

        const chApiKey = process.env.COMPANIES_HOUSE_API_KEY;
        if (chApiKey) {
            try {
                const authHeader = 'Basic ' + Buffer.from(`${chApiKey}:`).toString('base64');
                const cleaned = companyId.trim().toUpperCase();
                const isNumber = /^[A-Z0-9]{8}$/.test(cleaned) && /\d/.test(cleaned);

                let companyNumber = isNumber ? cleaned : '';

                if (!companyNumber) {
                    const searchResp = await fetch(
                        `https://api.company-information.service.gov.uk/search/companies?q=${encodeURIComponent(companyId.trim())}&items_per_page=1`,
                        { headers: { Authorization: authHeader } }
                    );
                    if (searchResp.ok) {
                        const searchData = await searchResp.json();
                        const firstMatch = searchData?.items?.[0];
                        if (firstMatch?.company_number) {
                            companyNumber = firstMatch.company_number;
                            resolvedCompanyName = firstMatch.title || resolvedCompanyName;
                        }
                    }
                }

                if (companyNumber) {
                    resolvedCompanyNumber = companyNumber;
                    const profileResp = await fetch(
                        `https://api.company-information.service.gov.uk/company/${encodeURIComponent(companyNumber)}`,
                        { headers: { Authorization: authHeader } }
                    );
                    if (profileResp.ok) {
                        const profile = await profileResp.json();
                        resolvedCompanyName = profile.company_name || resolvedCompanyName;
                        if (profile.confirmation_statement?.next_due) {
                            nextCs01Due = profile.confirmation_statement.next_due;
                        }
                    }
                }
            } catch (chErr) {
                console.error('Companies House lookup warning:', chErr);
            }
        }

        const fromAddress =
            process.env.RESEND_FROM_EMAIL || 'companyfiling.online <onboarding@resend.dev>';
        const adminEmail = process.env.ADMIN_EMAIL || '';

        const startFilingUrl = `https://companyfiling.online/?company=${encodeURIComponent(
            resolvedCompanyNumber || resolvedCompanyName
        )}&plan=${encodeURIComponent(plan || 'Annual Filing & Reminders (£59/year)')}`;

        const dueDateRow = nextCs01Due
            ? `<tr><td style="padding:8px 0;color:#9ca3af;">Next CS01 Due Date:</td><td style="padding:8px 0;color:#10b981;font-weight:700;">${nextCs01Due}</td></tr>`
            : '';

        const companyNumberRow = resolvedCompanyNumber
            ? `<tr><td style="padding:8px 0;color:#9ca3af;">Company Number:</td><td style="padding:8px 0;color:#ffffff;font-weight:600;">${resolvedCompanyNumber}</td></tr>`
            : '';

        const htmlBody = `
      <div style="font-family:Inter,Arial,sans-serif;background:#121212;color:#f4f4f5;padding:32px 20px;">
        <div style="max-width:560px;margin:0 auto;background:#1a1a1a;border:1px solid #27272a;border-radius:16px;padding:28px;">
          <h2 style="margin:0 0 12px;color:#ffffff;font-size:22px;">
            companyfiling<span style="color:#10b981;">.online</span> — Company Check Ready
          </h2>
          <p style="margin:0 0 20px;color:#d4d4d8;font-size:15px;line-height:1.6;">
            Hi ${directorName}, we have received your Confirmation Statement (CS01) check request. Here are your company details:
          </p>
          <table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:24px;">
            <tr><td style="padding:8px 0;color:#9ca3af;">Company Name:</td><td style="padding:8px 0;color:#ffffff;font-weight:600;">${resolvedCompanyName}</td></tr>
            ${companyNumberRow}
            ${dueDateRow}
            <tr><td style="padding:8px 0;color:#9ca3af;">Selected Plan:</td><td style="padding:8px 0;color:#ffffff;font-weight:600;">${plan || 'Annual Filing & Reminders (£59/year)'}</td></tr>
          </table>
          <a href="${startFilingUrl}" style="display:inline-block;background:#10b981;color:#09090b;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:10px;font-size:14px;">
            Continue to Verification &amp; CS01 Filing &rarr;
          </a>
          <p style="margin:24px 0 0;color:#71717a;font-size:12px;">
            Includes the £50 Companies House statutory digital fee and guided director verification.
          </p>
        </div>
      </div>
    `;

        // 1. Send confirmation email to the director
        const customerEmailResp = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${resendApiKey}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                from: fromAddress,
                to: [email.trim()],
                subject: `CS01 Filing Check: ${resolvedCompanyName}${nextCs01Due ? ` (Due ${nextCs01Due})` : ''}`,
                html: htmlBody,
            }),
        });

        if (!customerEmailResp.ok) {
            const errText = await customerEmailResp.text();
            console.error('Resend customer email error:', errText);
            return res.status(502).json({
                error: 'Failed to send email via Resend. Check your RESEND_FROM_EMAIL domain verification.',
            });
        }

        // 2. Optional: Send copy to your admin inbox if ADMIN_EMAIL is configured
        if (adminEmail) {
            await fetch('https://api.resend.com/emails', {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${resendApiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    from: fromAddress,
                    to: [adminEmail],
                    subject: `New CS01 Lead: ${resolvedCompanyName} (${directorName})`,
                    html: `<p><strong>Director:</strong> ${directorName} (${email})</p>
                 <p><strong>Company:</strong> ${resolvedCompanyName} ${resolvedCompanyNumber}</p>
                 <p><strong>Next CS01 Due:</strong> ${nextCs01Due || 'Not fetched'}</p>
                 <p><strong>Plan:</strong> ${plan}</p>
                 <p><strong>Notes:</strong> ${notes || 'None'}</p>`,
                }),
            });
        }

        return res.status(200).json({
            ok: true,
            companyName: resolvedCompanyName,
            companyNumber: resolvedCompanyNumber,
            nextDue: nextCs01Due,
        });
    } catch (err) {
        console.error('company-inquiry handler error:', err);
        return res.status(500).json({ error: 'Unexpected server error while sending email.' });
    }
=======
export default async function handler(req, res) {
    if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
        const { companyId, directorName, email, plan, notes } = req.body || {};

        if (!companyId || !directorName || !email) {
            return res.status(400).json({
                error: 'Company name/number, director name, and email address are required.',
            });
        }

        const resendApiKey = process.env.RESEND_API_KEY;
        if (!resendApiKey) {
            return res.status(500).json({
                error: 'Email service is not configured yet (missing RESEND_API_KEY on Vercel).',
            });
        }

        // Optional: Look up live CS01 due date from Companies House REST API
        let resolvedCompanyName = companyId.trim();
        let resolvedCompanyNumber = '';
        let nextCs01Due = '';

        const chApiKey = process.env.COMPANIES_HOUSE_API_KEY;
        if (chApiKey) {
            try {
                const authHeader = 'Basic ' + Buffer.from(`${chApiKey}:`).toString('base64');
                const cleaned = companyId.trim().toUpperCase();
                const isNumber = /^[A-Z0-9]{8}$/.test(cleaned) && /\d/.test(cleaned);

                let companyNumber = isNumber ? cleaned : '';

                if (!companyNumber) {
                    const searchResp = await fetch(
                        `https://api.company-information.service.gov.uk/search/companies?q=${encodeURIComponent(companyId.trim())}&items_per_page=1`,
                        { headers: { Authorization: authHeader } }
                    );
                    if (searchResp.ok) {
                        const searchData = await searchResp.json();
                        const firstMatch = searchData?.items?.[0];
                        if (firstMatch?.company_number) {
                            companyNumber = firstMatch.company_number;
                            resolvedCompanyName = firstMatch.title || resolvedCompanyName;
                        }
                    }
                }

                if (companyNumber) {
                    resolvedCompanyNumber = companyNumber;
                    const profileResp = await fetch(
                        `https://api.company-information.service.gov.uk/company/${encodeURIComponent(companyNumber)}`,
                        { headers: { Authorization: authHeader } }
                    );
                    if (profileResp.ok) {
                        const profile = await profileResp.json();
                        resolvedCompanyName = profile.company_name || resolvedCompanyName;
                        if (profile.confirmation_statement?.next_due) {
                            nextCs01Due = profile.confirmation_statement.next_due;
                        }
                    }
                }
            } catch (chErr) {
                console.error('Companies House lookup warning:', chErr);
            }
        }

        const fromAddress =
            process.env.RESEND_FROM_EMAIL || 'companyfiling.online <onboarding@resend.dev>';
        const adminEmail = process.env.ADMIN_EMAIL || '';

        const startFilingUrl = `https://companyfiling.online/?company=${encodeURIComponent(
            resolvedCompanyNumber || resolvedCompanyName
        )}&plan=${encodeURIComponent(plan || 'Annual Filing & Reminders (£59/year)')}`;

        const dueDateRow = nextCs01Due
            ? `<tr><td style="padding:8px 0;color:#9ca3af;">Next CS01 Due Date:</td><td style="padding:8px 0;color:#10b981;font-weight:700;">${nextCs01Due}</td></tr>`
            : '';

        const companyNumberRow = resolvedCompanyNumber
            ? `<tr><td style="padding:8px 0;color:#9ca3af;">Company Number:</td><td style="padding:8px 0;color:#ffffff;font-weight:600;">${resolvedCompanyNumber}</td></tr>`
            : '';

        const htmlBody = `
      <div style="font-family:Inter,Arial,sans-serif;background:#121212;color:#f4f4f5;padding:32px 20px;">
        <div style="max-width:560px;margin:0 auto;background:#1a1a1a;border:1px solid #27272a;border-radius:16px;padding:28px;">
          <h2 style="margin:0 0 12px;color:#ffffff;font-size:22px;">
            companyfiling<span style="color:#10b981;">.online</span> — Company Check Ready
          </h2>
          <p style="margin:0 0 20px;color:#d4d4d8;font-size:15px;line-height:1.6;">
            Hi ${directorName}, we have received your Confirmation Statement (CS01) check request. Here are your company details:
          </p>
          <table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:24px;">
            <tr><td style="padding:8px 0;color:#9ca3af;">Company Name:</td><td style="padding:8px 0;color:#ffffff;font-weight:600;">${resolvedCompanyName}</td></tr>
            ${companyNumberRow}
            ${dueDateRow}
            <tr><td style="padding:8px 0;color:#9ca3af;">Selected Plan:</td><td style="padding:8px 0;color:#ffffff;font-weight:600;">${plan || 'Annual Filing & Reminders (£59/year)'}</td></tr>
          </table>
          <a href="${startFilingUrl}" style="display:inline-block;background:#10b981;color:#09090b;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:10px;font-size:14px;">
            Continue to Verification &amp; CS01 Filing &rarr;
          </a>
          <p style="margin:24px 0 0;color:#71717a;font-size:12px;">
            Includes the £50 Companies House statutory digital fee and guided director verification.
          </p>
        </div>
      </div>
    `;

        // 1. Send confirmation email to the director
        const customerEmailResp = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${resendApiKey}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                from: fromAddress,
                to: [email.trim()],
                subject: `CS01 Filing Check: ${resolvedCompanyName}${nextCs01Due ? ` (Due ${nextCs01Due})` : ''}`,
                html: htmlBody,
            }),
        });

        if (!customerEmailResp.ok) {
            const errText = await customerEmailResp.text();
            console.error('Resend customer email error:', errText);
            return res.status(502).json({
                error: 'Failed to send email via Resend. Check your RESEND_FROM_EMAIL domain verification.',
            });
        }

        // 2. Optional: Send copy to your admin inbox if ADMIN_EMAIL is configured
        if (adminEmail) {
            await fetch('https://api.resend.com/emails', {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${resendApiKey}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    from: fromAddress,
                    to: [adminEmail],
                    subject: `New CS01 Lead: ${resolvedCompanyName} (${directorName})`,
                    html: `<p><strong>Director:</strong> ${directorName} (${email})</p>
                 <p><strong>Company:</strong> ${resolvedCompanyName} ${resolvedCompanyNumber}</p>
                 <p><strong>Next CS01 Due:</strong> ${nextCs01Due || 'Not fetched'}</p>
                 <p><strong>Plan:</strong> ${plan}</p>
                 <p><strong>Notes:</strong> ${notes || 'None'}</p>`,
                }),
            });
        }

        return res.status(200).json({
            ok: true,
            companyName: resolvedCompanyName,
            companyNumber: resolvedCompanyNumber,
            nextDue: nextCs01Due,
        });
    } catch (err) {
        console.error('company-inquiry handler error:', err);
        return res.status(500).json({ error: 'Unexpected server error while sending email.' });
    }
>>>>>>> bacf501 (Add ClientApp portal routing and Stripe CSP headers)
}
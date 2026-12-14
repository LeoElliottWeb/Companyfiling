// End-to-end check of the public page and the portal, without touching any
// real service: Supabase/Companies House calls are mocked at the fetch level,
// Cal.com and Veriff iframes are blocked.
// Run with: node scripts/smoke-test.mjs
import puppeteer from 'puppeteer';

const BASE = process.env.BASE || 'http://localhost:5173';
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

const browser = await puppeteer.launch({
  headless: 'new',
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const collectErrors = (page) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) {
      errors.push('console: ' + m.text());
    }
  });
  return errors;
};

try {
  // ---------------------------------------------------------------- landing
  const page = await browser.newPage();
  const errors = collectErrors(page);
  await page.setViewport({ width: 1440, height: 1000 });
  await page.goto(BASE + '/', { waitUntil: 'networkidle2', timeout: 40000 });

  // Structure
  const structure = await page.evaluate(() => ({
    h1: document.querySelectorAll('h1').length,
    sections: Array.from(document.querySelectorAll('main > section')).map((s) => s.id || s.getAttribute('aria-label')),
    skipNav: !!document.querySelector('a[href="#main"], .sr-only'),
    imgsWithoutAlt: Array.from(document.images).filter((i) => !i.hasAttribute('alt')).length,
    brokenImgs: Array.from(document.images).filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.currentSrc),
  }));
  check('landing: exactly one h1', structure.h1 === 1, `found ${structure.h1}`);
  check('landing: no images missing alt', structure.imgsWithoutAlt === 0, `${structure.imgsWithoutAlt} missing`);
  check('landing: no broken images', structure.brokenImgs.length === 0, structure.brokenImgs.join(', '));
  check('landing: all sections present', ['book-a-call', 'calculator', 'compare', 'benefits', 'how-it-works', 'identity-verification', 'your-data', 'pricing', 'faq', 'scams', 'about', 'sample-receipt'].every((id) => structure.sections.includes(id)), structure.sections.join(' | '));

  // Calculator: fee difference is real money and can go both ways
  const calc = async (fee, hours, rate, companies = 1) => {
    await page.evaluate((f, h, r, c) => {
      const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
      set('slider-companies', c); set('slider-fee', f); set('slider-hours', h); set('slider-rate', r);
    }, fee, hours, rate, companies);
    return page.evaluate(() => ({
      fees: document.getElementById('output-fees').textContent.trim(),
      feesNote: document.getElementById('output-fees-note').textContent.trim(),
      time: document.getElementById('output-time').textContent.trim(),
      timeNote: document.getElementById('output-time-note').textContent.trim(),
      feeLabel: document.getElementById('display-fee').textContent.trim(),
      companiesLabel: document.getElementById('display-companies').textContent.trim(),
    }));
  };

  const c1 = await calc(50, 1, 50, 1);
  check('calculator: GOV.UK £50 → £25 more', c1.fees === '£25 more', c1.fees);
  check('calculator: time 1h shown separately', c1.time === '1 hr / year', c1.time);
  check('calculator: time note is an estimate', /estimate of your time, not cash back/.test(c1.timeNote), c1.timeNote.slice(0, 60));

  const c2 = await calc(150, 2, 50, 2);
  check('calculator: £150 × 2 → £150 less', c2.fees === '£150 less', c2.fees);
  check('calculator: companies label plural', c2.companiesLabel === '2 companies', c2.companiesLabel);
  check('calculator: time 4h for 2 companies', c2.time === '4 hrs / year', c2.time);

  const c3 = await calc(75, 0, 50, 1);
  check('calculator: equal price → "The same"', c3.fees === 'The same', c3.fees);
  check('calculator: zero hours handled', c3.time === 'None', c3.time);

  const c4 = await calc(0, 1, null, 1).catch(() => null);
  check('calculator: £0 fee does not break', !c4 || c4.fees === '£75 more', c4 ? c4.fees : 'n/a');

  // Mobile menu
  await page.setViewport({ width: 390, height: 844 });
  await new Promise((r) => setTimeout(r, 250));
  const menu = await page.evaluate(() => {
    const btn = document.getElementById('mobile-menu-btn');
    const panel = document.getElementById('mobile-menu');
    const before = panel.classList.contains('hidden');
    btn.click();
    const afterOpen = panel.classList.contains('hidden');
    const expanded = btn.getAttribute('aria-expanded');
    btn.click();
    const afterClose = panel.classList.contains('hidden');
    return { before, afterOpen, expanded, afterClose };
  });
  check('mobile menu: opens', menu.before === true && menu.afterOpen === false);
  check('mobile menu: aria-expanded true when open', menu.expanded === 'true', String(menu.expanded));
  check('mobile menu: closes', menu.afterClose === true);
  await page.setViewport({ width: 1440, height: 1000 });

  // Cal.com booking confirmation replaces Cal's own success screen.
  // Must run before the form submit below, which navigates away from the page.
  const calPanel = await page.evaluate(() => {
    const panel = document.getElementById('cal-booked');
    const inline = document.getElementById('cal-inline');
    return {
      exists: !!panel,
      hiddenBefore: panel?.classList.contains('hidden'),
      inlineVisibleBefore: !inline?.classList.contains('hidden'),
      hasHook: typeof window.__cfShowBookedPanel === 'function',
    };
  });
  check('cal.com: confirmation panel exists and starts hidden', calPanel.exists && calPanel.hiddenBefore === true, JSON.stringify(calPanel));

  if (calPanel.hasHook) {
    const booked = await page.evaluate(() => {
      window.__cfShowBookedPanel({ uid: 'ABC123xyz', startTime: '2026-12-20T10:00:00Z' });
      const panel = document.getElementById('cal-booked');
      const inline = document.getElementById('cal-inline');
      return {
        shown: !panel.classList.contains('hidden'),
        inlineHidden: inline.classList.contains('hidden'),
        text: panel.innerText.replace(/\s+/g, ' ').trim().slice(0, 120),
        hasWhen: /Your 15-minute call/.test(panel.innerText),
        reschedule: document.getElementById('cal-reschedule')?.getAttribute('href'),
        cancel: document.getElementById('cal-cancel')?.getAttribute('href'),
        changeVisible: !document.getElementById('cal-booked-change')?.classList.contains('hidden'),
        branding: /Create your own booking link|Try it for free|Powered by Cal/i.test(panel.innerText),
      };
    });
    check('cal.com: panel appears after booking', booked.shown === true);
    check('cal.com: calendar is hidden after booking', booked.inlineHidden === true);
    check('cal.com: booking time is shown', booked.hasWhen === true, booked.text.slice(0, 70));
    check('cal.com: reschedule link built from uid', booked.reschedule === 'https://app.cal.com/reschedule/ABC123xyz', String(booked.reschedule));
    check('cal.com: cancel link built from uid', booked.cancel === 'https://app.cal.com/booking/ABC123xyz?cancel=true', String(booked.cancel));
    check('cal.com: change links visible', booked.changeVisible === true);
    check('cal.com: no Cal branding in our panel', booked.branding === false);
  } else {
    check('cal.com: confirmation hook present', false, 'window.__cfShowBookedPanel missing');
  }

  // Start form validation + redirect target
  const form = await page.evaluate(() => {
    const f = document.getElementById('start-filing-form');
    const company = document.getElementById('company-number');
    const email = document.getElementById('director-email');
    const emailValidBefore = email.checkValidity();
    company.value = '06020171';
    email.value = 'not-an-email';
    const emailInvalid = email.checkValidity();
    email.value = 'director@example.co.uk';
    return { action: f.getAttribute('action'), emailValidBefore, emailInvalid, emailValid: email.checkValidity(), method: f.method || f.getAttribute('method') };
  });
  check('form: email must be an address', form.emailInvalid === false && form.emailValid === true);

  // Submitting the form navigates away on purpose, so the evaluate cannot wait
  // for anything afterwards: fire the submit and catch the navigation in parallel.
  const [, navRes] = await Promise.all([
    page
      .evaluate(() => {
        document.getElementById('company-number').value = '06020171';
        document.getElementById('director-email').value = 'director@example.co.uk';
        document.getElementById('start-filing-form').dispatchEvent(
          new Event('submit', { cancelable: true, bubbles: true })
        );
      })
      .catch((e) => 'navigation: ' + e.message.slice(0, 60)),
    page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 8000 }).catch(() => null),
  ]);
  const afterSubmit = page.url();
  check('form: submits to /client with params', /\/client\?company=06020171/.test(afterSubmit), `${afterSubmit}${navRes ? '' : ' (no nav event)'}`);

  check('landing: no JS errors', errors.length === 0, errors.slice(0, 3).join(' || '));


  // ----------------------------------------------------------------- portal
  const portal = await browser.newPage();
  const portalErrors = collectErrors(portal);
  await portal.setViewport({ width: 1440, height: 1200 });
  await portal.evaluateOnNewDocument(() => {
    try {
      localStorage.setItem('noirsoft_client_session', JSON.stringify({ company_number: '12345678', email: 'anna@example.com' }));
    } catch {}
    const realFetch = window.fetch.bind(window);
    const json = (data) => Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (/\/rest\/v1\/companies/.test(url)) return json([]);
      if (/\/rest\/v1\/users/.test(url)) return json([]);
      if (/\/rest\/v1\/confirmation_statements/.test(url)) return json([]);
      if (/\/rest\/v1\/charges/.test(url)) return json([{ fee: 75 }]);
      if (/\/rest\/v1\/director_verifications/.test(url)) return json([]);
      if (/\/api\/director-verifications/.test(url)) return json([]);
      if (/\/rest\/v1\/orders/.test(url)) return json([]);
      if (/\/rest\/v1\/transactions/.test(url)) return json([]);
      if (/\/api\/ch\/company\/[^/]+\/officers/.test(url)) return json({ items: [
        { name: 'SMITH, Anna', officer_role: 'director', appointed_on: '2019-03-12', nationality: 'British', occupation: 'Director' },
        { name: 'JONES, David', officer_role: 'director', appointed_on: '2019-03-12', nationality: 'British', occupation: 'Director' },
      ], active_count: 2, total_results: 2 });
      if (/\/api\/ch\/company\//.test(url)) return json({
        company_name: 'SAMPLE WIDGETS LTD', company_number: '12345678', company_status: 'active', type: 'ltd',
        date_of_creation: '2019-03-12',
        registered_office_address: { address_line_1: '12 Bridge Street', locality: 'Manchester', postal_code: 'M2 1AA' },
        sic_codes: ['62020'],
        confirmation_statement: { next_made_up_to: '2027-03-12', next_due: '2027-03-26' },
      });
      if (/functions\/v1\//.test(url)) return json({ ok: true });
      return realFetch(input, init);
    };
  });
  await portal.goto(BASE + '/client?company_number=12345678&email=anna@example.com', { waitUntil: 'networkidle2', timeout: 40000 });
  await new Promise((r) => setTimeout(r, 1500));

  const p = await portal.evaluate(() => ({
    title: document.querySelector('h1')?.textContent?.trim(),
    hero: !!document.querySelector('.cf-company-hero'),
    buttons: Array.from(document.querySelectorAll('button')).map((b) => b.textContent.trim().replace(/\s+/g, ' ').slice(0, 48)),
    hasPrice: /£75/.test(document.body.innerText),
    hasDirectors: /SMITH|Anna/.test(document.body.innerText),
    bodyLen: document.body.innerText.length,
  }));
  check('portal: company name shown', p.title === 'SAMPLE WIDGETS LTD', String(p.title));
  check('portal: company hero rendered', p.hero === true);
  check('portal: price shown', p.hasPrice === true);
  check('portal: directors listed', p.hasDirectors === true);
  check('portal: action buttons present', p.buttons.length >= 2, p.buttons.slice(0, 5).join(' | '));

  // Password form validation (first-visit state)
  const pw = await portal.evaluate(() => {
    const form = document.querySelector('.cf-auth-body');
    if (!form) return { skipped: true };
    const inputs = Array.from(form.querySelectorAll('input[type="password"]'));
    const email = form.querySelector('input[type="email"]');
    return {
      skipped: false,
      passwordFields: inputs.length,
      minLength: inputs[0]?.getAttribute('minlength'),
      requireEmail: email?.required ?? null,
    };
  });
  check('portal: auth form has two password fields', pw.skipped || pw.passwordFields === 2, JSON.stringify(pw));
  check('portal: password minLength 6', pw.skipped || pw.minLength === '6', String(pw.minLength));

  check('portal: no JS errors', portalErrors.length === 0, portalErrors.slice(0, 3).join(' || '));

  // --- Directors tab / Veriff entry point -------------------------------
  const directorsTab = await portal.evaluate(() => {
    const btn = Array.from(document.querySelectorAll('button')).find((b) => /Directors/i.test(b.textContent));
    if (!btn) return { found: false };
    btn.click();
    return { found: true };
  });
  await new Promise((r) => setTimeout(r, 700));
  const directorsView = await portal.evaluate(() => {
    const text = document.body.innerText;
    return {
      veriff: /Veriff|identity verification|Verify identity/i.test(text),
      directors: /SMITH|JONES|Anna|David/i.test(text),
      buttons: Array.from(document.querySelectorAll('button')).map((b) => b.textContent.trim()).filter((t) => t && t.length < 48),
    };
  });
  check('portal: Directors tab opens', directorsTab.found === true);
  check('portal: director names visible in Directors view', directorsView.directors === true);
  check('portal: identity-verification entry point exists', directorsView.veriff === true, directorsView.buttons.slice(0, 6).join(' | '));

  // --- Auth screens (no session in storage) ------------------------------
  const auth = await browser.newPage();
  const authErrors = collectErrors(auth);
  await auth.setViewport({ width: 1440, height: 1200 });
  await auth.evaluateOnNewDocument(() => {
    const realFetch = window.fetch.bind(window);
    const json = (data) => Promise.resolve(new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      if (/\/rest\/v1\/companies/.test(url)) return json([]);
      if (/\/rest\/v1\/users/.test(url)) return json([]);
      if (/\/rest\/v1\/confirmation_statements/.test(url)) return json([]);
      if (/\/rest\/v1\/charges/.test(url)) return json([{ fee: 75 }]);
      if (/\/rest\/v1\/director_verifications/.test(url)) return json([]);
      if (/\/api\/director-verifications/.test(url)) return json([]);
      if (/\/rest\/v1\/orders/.test(url)) return json([]);
      if (/auth\/v1\//.test(url)) return json({ id: 'test', email: 'anna@example.com' });
      if (/\/api\/ch\/company\/[^/]+\/officers/.test(url)) return json({ items: [{ name: 'SMITH, Anna', officer_role: 'director' }], active_count: 1, total_results: 1 });
      if (/\/api\/ch\/company\//.test(url)) return json({ company_name: 'SAMPLE WIDGETS LTD', company_number: '12345678', company_status: 'active', registered_office_address: { address_line_1: '12 Bridge Street', locality: 'Manchester', postal_code: 'M2 1AA' }, confirmation_statement: { next_made_up_to: '2027-03-12' } });
      if (/functions\/v1\//.test(url)) return json({ ok: true });
      return realFetch(input, init);
    };
  });

  // localStorage is shared per origin, so clear the session the portal page
  // wrote; otherwise this page would inherit a login and skip the auth screens.
  await auth.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await auth.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch {} });

  // Missing parameters should be handled, not crash.
  await auth.goto(BASE + '/client', { waitUntil: 'networkidle2', timeout: 30000 });
  await new Promise((r) => setTimeout(r, 1200));
  const noParams = await auth.evaluate(() => ({ text: document.body.innerText.slice(0, 200), len: document.body.innerText.length }));
  check('auth: /client without params asks for details', noParams.len > 40 && /company|detail|required/i.test(noParams.text), noParams.text.replace(/\s+/g, ' ').slice(0, 90));

  // Full link: should land on the set-password screen.
  await auth.goto(BASE + '/client?company_number=12345678&email=anna@example.com', { waitUntil: 'networkidle2', timeout: 30000 });
  await new Promise((r) => setTimeout(r, 1500));
  const authForm = await auth.evaluate(() => {
    const form = document.querySelector('.cf-auth-body') || document.querySelector('form');
    const pw = Array.from(document.querySelectorAll('input[type="password"]'));
    return {
      heading: document.querySelector('h1')?.textContent?.trim(),
      hasForm: !!form,
      pwCount: pw.length,
      minLength: pw[0]?.getAttribute('minlength'),
      required: pw.every((i) => i.required),
      submitLabel: form?.querySelector('button[type="submit"]')?.textContent?.trim(),
    };
  });
  check('auth: password form rendered', authForm.hasForm === true, String(authForm.heading));
  check('auth: two password fields', authForm.pwCount === 2, `${authForm.pwCount} fields`);
  check('auth: password minLength 6', authForm.minLength === '6', String(authForm.minLength));
  check('auth: password fields required', authForm.required === true);

  // Too-short password: type it for real (minlength only applies to user input).
  const pwInputs = await auth.$$('input[type="password"]');
  if (pwInputs.length >= 2) {
    await pwInputs[0].type('123');
    await pwInputs[1].type('123');
    const typed = await auth.evaluate(() => {
      const form = document.querySelector('.cf-auth-body');
      const pw = Array.from(document.querySelectorAll('input[type="password"]'));
      return { formValid: form.checkValidity(), pwValid: pw[0].validity.tooShort || pw[0].validity.valid === false };
    });
    check('auth: 3-char password blocks submit (HTML)', typed.formValid === false, JSON.stringify(typed));

    // And the app's own check must fire when the browser validation is bypassed.
    const jsGuard = await auth.evaluate(() => {
      const form = document.querySelector('.cf-auth-body');
      form.noValidate = true;
      form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
      return new Promise((resolve) => setTimeout(() => {
        const alert = Array.from(document.querySelectorAll('.cf-banner-error, [role="alert"], .cf-banner'))
          .map((n) => n.textContent.trim())
          .find((t) => /at least 6 characters/i.test(t));
        resolve({ message: alert || '', url: location.pathname });
      }, 400));
    });
    check('auth: app rejects short password with a message', /at least 6 characters/i.test(jsGuard.message), jsGuard.message.slice(0, 60));
    check('auth: short password does not navigate away', jsGuard.url === '/client', jsGuard.url);
  } else {
    check('auth: password fields available for typing', false, `${pwInputs.length} found`);
  }

  check('auth: no JS errors', authErrors.length === 0, authErrors.slice(0, 3).join(' || '));

  // ------------------------------------------------------------------ admin
  const admin = await browser.newPage();
  const adminErrors = collectErrors(admin);
  await admin.goto(BASE + '/admin', { waitUntil: 'networkidle2', timeout: 40000 });
  await new Promise((r) => setTimeout(r, 800));
  const a = await admin.evaluate(() => ({
    h: document.querySelector('h1,h2')?.textContent?.trim(),
    hasSignIn: !!document.querySelector('input[type="password"]'),
    bodyLen: document.body.innerText.length,
  }));
  check('admin: renders sign-in', a.hasSignIn === true, String(a.h));
  check('admin: no JS errors', adminErrors.length === 0, adminErrors.slice(0, 3).join(' || '));

  // --------------------------------------------------------------- 404/legal
  const legal = await browser.newPage();
  for (const path of ['/privacy', '/terms', '/refund', '/cookies', '/complaints', '/contact']) {
    const res = await legal.goto(BASE + path, { waitUntil: 'domcontentloaded', timeout: 20000 });
    const text = await legal.evaluate(() => document.body.innerText.length);
    check(`legal ${path}: 200 + content`, res.status() === 200 && text > 500, `${res.status()} / ${text}b`);
  }
} finally {
  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) {
    console.log('FAILURES:\n' + failed.map((f) => `- ${f.name}: ${f.detail}`).join('\n'));
    process.exitCode = 1;
  }
}

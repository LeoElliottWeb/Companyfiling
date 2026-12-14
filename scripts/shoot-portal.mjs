// Local dev helper: renders the client portal with mocked Companies House data
// and captures a screenshot for the marketing page. All company details are
// invented ("Sample Widgets Ltd") so no real customer data can leak.
//
// Mocking happens at the `fetch` level (not via request interception) because
// intercepting requests breaks Vite's dev-server module graph.
// Run with: node scripts/shoot-portal.mjs
import puppeteer from 'puppeteer';

const URL = 'http://localhost:5173/client?company_number=12345678&email=anna.smith@sample-widgets.example';
const OUT = process.env.SHOT_OUT || '/tmp/portal';

const profile = {
  company_name: 'SAMPLE WIDGETS LTD',
  company_number: '12345678',
  company_status: 'active',
  type: 'ltd',
  date_of_creation: '2019-03-12',
  jurisdiction: 'england-wales',
  registered_office_address: {
    address_line_1: '12 Bridge Street',
    address_line_2: 'Ancoats',
    locality: 'Manchester',
    postal_code: 'M2 1AA',
    country: 'England',
  },
  sic_codes: ['62020'],
  accounts: { next_made_up_to: '2027-03-31', next_due: '2027-12-31' },
  confirmation_statement: { next_made_up_to: '2027-03-12', next_due: '2027-03-26' },
};

const officers = {
  items: [
    {
      name: 'SMITH, Anna',
      officer_role: 'director',
      appointed_on: '2019-03-12',
      nationality: 'British',
      occupation: 'Company Director',
      address: { address_line_1: '12 Bridge Street', locality: 'Manchester', postal_code: 'M2 1AA' },
    },
    {
      name: 'JONES, David',
      officer_role: 'director',
      appointed_on: '2019-03-12',
      nationality: 'British',
      occupation: 'Company Director',
      address: { address_line_1: '12 Bridge Street', locality: 'Manchester', postal_code: 'M2 1AA' },
    },
  ],
  active_count: 2,
  total_results: 2,
};

const browser = await puppeteer.launch({
  headless: 'new',
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
});

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1400, deviceScaleFactor: 1 });

  await page.evaluateOnNewDocument(
    ({ profile, officers }) => {
      try {
        localStorage.setItem(
          'noirsoft_client_session',
          JSON.stringify({ company_number: '12345678', email: 'anna.smith@sample-widgets.example' })
        );
      } catch {
        /* sandboxed documents have no storage */
      }

      const realFetch = window.fetch.bind(window);
      const jsonResponse = (data) =>
        Promise.resolve(
          new Response(JSON.stringify(data), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        );

      window.fetch = (input, init) => {
        const url = typeof input === 'string' ? input : input?.url || '';
        if (/\/rest\/v1\/companies/.test(url)) return jsonResponse([]);
        if (/\/rest\/v1\/users/.test(url)) return jsonResponse([]);
        if (/\/rest\/v1\/confirmation_statements/.test(url)) return jsonResponse([]);
        if (/\/rest\/v1\/charges/.test(url)) return jsonResponse([{ fee: 75 }]);
        if (/\/rest\/v1\/director_verifications/.test(url)) return jsonResponse([]);
        if (/\/rest\/v1\/orders/.test(url)) return jsonResponse([]);
        if (/\/rest\/v1\/transactions/.test(url)) return jsonResponse([]);
        if (/\/api\/ch\/company\/[^/]+\/officers/.test(url)) return jsonResponse(officers);
        if (/\/api\/ch\/company\//.test(url)) return jsonResponse(profile);
        if (/functions\/v1\//.test(url)) return jsonResponse({ ok: true });
        return realFetch(input, init);
      };
    },
    { profile, officers }
  );

  page.on('pageerror', (e) => console.log('PAGEERROR', e.message.slice(0, 300)));

  await page.goto(URL, { waitUntil: 'networkidle2', timeout: 45000 });
  await new Promise((r) => setTimeout(r, 2000));
  await page.evaluate(() => document.fonts && document.fonts.ready);

  const info = await page.evaluate(() => ({
    h1: document.querySelector('h1')?.textContent?.trim(),
    hasHero: !!document.querySelector('.cf-company-hero'),
    bodyLen: document.body.innerText.length,
  }));
  console.log(JSON.stringify(info));

  await page.screenshot({ path: `${OUT}-full.png`, fullPage: true });
  await page.screenshot({ path: `${OUT}-top.png`, clip: { x: 0, y: 0, width: 1440, height: 1400 } });
  console.log('saved', `${OUT}-full.png`);
} finally {
  await browser.close();
}

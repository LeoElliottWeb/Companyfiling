// Local dev helper: capture the landing page so layout changes can be reviewed
// without opening a browser. Run with: node scripts/shoot-landing.mjs
import puppeteer from 'puppeteer';

const URL = process.env.SHOT_URL || 'http://localhost:5173/';
const OUT = process.env.SHOT_OUT || '/tmp/landing';

const browser = await puppeteer.launch({
  headless: 'new',
  executablePath: '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
});

try {
  for (const [name, viewport] of Object.entries({
    desktop: { width: 1440, height: 1000, deviceScaleFactor: 1 },
    tablet: { width: 834, height: 1100, deviceScaleFactor: 1 },
    mobile: { width: 390, height: 844, deviceScaleFactor: 1 },
  })) {
    const page = await browser.newPage();
    await page.setViewport(viewport);
    await page.goto(URL, { waitUntil: 'networkidle2', timeout: 30000 });

    // Kill the Cal.com iframe so the shot is deterministic and offline-safe.
    await page.evaluate(() => {
      document.querySelectorAll('iframe').forEach((f) => f.remove());
      document.querySelectorAll('[id^="cal-loading"]').forEach((n) => n.remove());
    });
    await page.evaluate(() => document.fonts && document.fonts.ready);
    await new Promise((r) => setTimeout(r, 400));

    await page.screenshot({ path: `${OUT}-${name}.png`, fullPage: true });
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      height: document.documentElement.scrollHeight,
    }));
    console.log(name, JSON.stringify(overflow));
    await page.close();
  }
} finally {
  await browser.close();
}

import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import dns from 'node:dns';
import { fileURLToPath } from 'node:url';
import scrapeHandler from './api/scrape-email.js';

// Force Node.js to use Cloudflare's DNS to bypass local network issues
dns.setDefaultResultOrder('ipv4first');
dns.setServers(['1.1.1.1', '8.8.8.8']);

// Routes that belong to the client portal / admin / scraper single-page app.
// In production vercel.json rewrites the same prefixes to /client.html.
const SPA_PREFIXES = ['/client', '/start', '/admin', '/scraper'];

// Old location of the marketing page (it used to live under /info/).
const MOVED_PREFIX = '/info';

// Document pages stored as static files but linked without ".html".
const DOC_ROUTES = {
    '/privacy': '/privacy.html',
    '/terms': '/terms.html',
    '/refund': '/refund.html',
    '/cookies': '/cookies.html',
    '/complaints': '/complaints.html',
    '/contact': '/contact.html',
};

/**
 * Dev-server parity with vercel.json:
 *  - "/" serves the static landing page (index.html) with no redirect;
 *  - SPA prefixes are served by client.html instead of the landing page;
 *  - /info/* answers with the same permanent redirects as production.
 * Installed before Vite's own middlewares so the URL is rewritten before the
 * html fallback decides which document to send.
 */
function routingParity() {
    return {
        name: 'routing-parity',
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                if (req.method !== 'GET' && req.method !== 'HEAD') return next();

                const [pathname, search] = (req.url || '/').split('?');
                const query = search ? `?${search}` : '';

                if (pathname === '/refunds.html') {
                    res.writeHead(301, { Location: `/refund${query}` });
                    return res.end();
                }

                if (pathname === MOVED_PREFIX || pathname === `${MOVED_PREFIX}/` || pathname === `${MOVED_PREFIX}/index.html`) {
                    res.writeHead(301, { Location: `/${query}` });
                    return res.end();
                }
                if (pathname.startsWith(`${MOVED_PREFIX}/`)) {
                    res.writeHead(301, { Location: `${pathname.slice(MOVED_PREFIX.length)}${query}` });
                    return res.end();
                }

                const docFile = DOC_ROUTES[pathname];
                if (docFile) {
                    req.url = `${docFile}${query}`;
                    return next();
                }

                const isSpaRoute = SPA_PREFIXES.some(
                    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
                );
                if (isSpaRoute) {
                    req.url = `/client.html${query}`;
                }
                return next();
            });
        },
    };
}

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), '');
    Object.assign(process.env, env);

    return {
        plugins: [
            react(),
            tailwindcss(),
            routingParity(),
            {
                name: 'local-api-middleware',
                configureServer(server) {
                    server.middlewares.use('/api/scrape-email', (req, res) => {
                        let body = '';
                        req.on('data', (chunk) => {
                            body += chunk.toString();
                        });
                        req.on('end', async () => {
                            try {
                                req.body = body ? JSON.parse(body) : {};
                            } catch {
                                req.body = {};
                            }
                            res.status = (code) => {
                                res.statusCode = code;
                                return res;
                            };
                            res.json = (data) => {
                                res.setHeader('Content-Type', 'application/json');
                                res.end(JSON.stringify(data));
                            };
                            await scrapeHandler(req, res);
                        });
                    });
                },
            },
        ],
        build: {
            rollupOptions: {
                input: {
                    landing: fileURLToPath(new URL('./index.html', import.meta.url)),
                    client: fileURLToPath(new URL('./client.html', import.meta.url)),
                },
            },
        },
        server: {
            proxy: {
                '/api/supabase': {
                    target: 'https://xptlootjhzsunvsqqkro.supabase.co',
                    changeOrigin: true,
                    secure: false,
                    rewrite: (path) => path.replace(/^\/api\/supabase/, ''),
                },
                '/api/ch': {
                    target: 'https://api.company-information.service.gov.uk',
                    changeOrigin: true,
                    secure: false,
                    rewrite: (path) => path.replace(/^\/api\/ch/, ''),
                },
            },
        },
    };
});
import { resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import businessFacts from './vite-plugins/business-facts.js';

export default defineConfig(({ mode }) => {
    // '' as the prefix loads every variable (not just VITE_*), so the dev proxy can
    // sign its Companies House requests. Nothing loaded here reaches the bundle.
    const env = loadEnv(mode, process.cwd(), '');
    const chApiKey = env.COMPANIES_HOUSE_API_KEY;

    return {
        plugins: [react(), tailwindcss(), businessFacts()],
        build: {
            rollupOptions: {
                // The legal pages are real pages, not part of the single-page app: they
                // load without JavaScript and are linked from every footer.
                input: {
                    main: resolve(process.cwd(), 'index.html'),
                    info: resolve(process.cwd(), 'info/index.html'),
                    privacy: resolve(process.cwd(), 'legal/privacy.html'),
                    terms: resolve(process.cwd(), 'legal/terms.html'),
                    complaints: resolve(process.cwd(), 'legal/complaints.html'),
                    cookies: resolve(process.cwd(), 'legal/cookies.html'),
                    accessibility: resolve(process.cwd(), 'legal/accessibility.html'),
                },
            },
        },
        server: {
            proxy: {
                // Mirrors the /api/ch -> api/ch-proxy rewrite in vercel.json, so the
                // browser never sees the Companies House key in development either.
                '/api/ch': {
                    target: 'https://api.company-information.service.gov.uk',
                    changeOrigin: true,
                    secure: true,
                    rewrite: (path) => path.replace(/^\/api\/ch/, ''),
                    configure: (proxy) => {
                        proxy.on('proxyReq', (proxyReq) => {
                            if (!chApiKey) return;
                            proxyReq.setHeader(
                                'Authorization',
                                `Basic ${Buffer.from(`${chApiKey}:`).toString('base64')}`
                            );
                        });
                    },
                },
            },
        },
    };
});
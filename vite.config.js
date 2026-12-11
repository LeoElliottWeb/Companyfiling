import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
    // '' as the prefix loads every variable (not just VITE_*), so the dev proxy can
    // sign its Companies House requests. Nothing loaded here reaches the bundle.
    const env = loadEnv(mode, process.cwd(), '');
    const chApiKey = env.COMPANIES_HOUSE_API_KEY;

    return {
        plugins: [react()],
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
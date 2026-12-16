import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import dns from 'node:dns';
import scrapeHandler from './api/scrape-email.js';

// Force Node.js to use Cloudflare's DNS to bypass local network issues
dns.setDefaultResultOrder('ipv4first');
dns.setServers(['1.1.1.1', '8.8.8.8']);

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, process.cwd(), '');
    Object.assign(process.env, env);

    return {
        plugins: [
            react(),
            tailwindcss(),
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
        server: {
            proxy: {
                '/api/supabase': {
                    target: 'https://xpltoolhjzsunvsqqkro.supabase.co',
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

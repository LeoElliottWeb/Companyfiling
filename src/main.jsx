import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import ClientApp from './ClientApp.jsx';
import EmailScraper from './EmailScraper.jsx';

const path = window.location.pathname.toLowerCase();

// Redirect root domain visitors to /info/index.html
if (path === '/' || path === '/index.html') {
    window.location.replace('/info/index.html');
} else if (path === '/info' || path === '/info/') {
    // Vite's SPA fallback would render the client portal here; send visitors
    // to the static marketing page instead (prod gets the same via vercel.json).
    window.location.replace(`/info/index.html${window.location.search}${window.location.hash}`);
} else {
    const isAdmin = path.startsWith('/admin');
    const isScraper = path.startsWith('/scraper');

    ReactDOM.createRoot(document.getElementById('root')).render(
        <React.StrictMode>
            {isScraper ? <EmailScraper /> : isAdmin ? <App /> : <ClientApp />}
        </React.StrictMode>
    );
}
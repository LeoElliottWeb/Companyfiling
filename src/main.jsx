import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import ClientApp from './ClientApp.jsx';
import EmailScraper from './EmailScraper.jsx';

const path = window.location.pathname.toLowerCase();

// The SPA fallback (/client, /start, …) also catches "/info" and "/info/".
// Send those to the static marketing page, preserving any #anchor such as
// /info#get-started. Root visitors are redirected the same way.
if (path === '/' || path === '/index.html' || path === '/info' || path === '/info/') {
    window.location.replace(`/info/index.html${window.location.hash}`);
} else {
    const isAdmin = path.startsWith('/admin');
    const isScraper = path.startsWith('/scraper');

    ReactDOM.createRoot(document.getElementById('root')).render(
        <React.StrictMode>
            {isScraper ? <EmailScraper /> : isAdmin ? <App /> : <ClientApp />}
        </React.StrictMode>
    );
}
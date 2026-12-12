import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import ClientApp from './ClientApp.jsx';
import EmailScraper from './EmailScraper.jsx';

// This bundle is only loaded by client.html. It never renders the marketing
// page: "/" is served as static HTML (index.html), so there is no redirect and
// no flash of an empty root element before the real page appears.
const path = window.location.pathname.toLowerCase();

const isAdmin = path.startsWith('/admin');
const isScraper = path.startsWith('/scraper');

ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
        {isScraper ? <EmailScraper /> : isAdmin ? <App /> : <ClientApp />}
    </React.StrictMode>
);

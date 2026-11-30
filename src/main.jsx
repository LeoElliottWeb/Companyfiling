import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import ClientApp from './ClientApp.jsx';
import EmailScraper from './EmailScraper.jsx';

const path = window.location.pathname.toLowerCase();
const isClientPortal = path.startsWith('/client');
const isScraper = path.startsWith('/scraper');

ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
        {isScraper ? <EmailScraper /> : isClientPortal ? <ClientApp /> : <App />}
    </React.StrictMode>
);
import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/fonts.css';
import './styles/tokens.css';
import App from './App.jsx';
import ClientApp from './ClientApp.jsx';
import EmailScraper from './EmailScraper.jsx';

const path = window.location.pathname.toLowerCase();

// Redirect root domain visitors to /info/index.html
if (path === '/' || path === '/index.html') {
    window.location.replace('/info/index.html');
} else {
    const isAdmin = path.startsWith('/admin');
    const isScraper = path.startsWith('/scraper');

    ReactDOM.createRoot(document.getElementById('root')).render(
        <React.StrictMode>
            {isScraper ? <EmailScraper /> : isAdmin ? <App /> : <ClientApp />}
        </React.StrictMode>
    );
}
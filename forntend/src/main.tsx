import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AppProviders } from './app/providers';
import { AppRouter } from './app/router';
import './styles/globals.css';

createRoot(document.getElementById('root')!).render(<StrictMode><AppProviders><AppRouter/></AppProviders></StrictMode>);

// Minimal offline fallback for the installed app (Android TWA / PWA installs).
// Network-first, never caches the app shell or API/WebSocket traffic.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* Offline fallback is progressive enhancement only. */
    });
  });
}

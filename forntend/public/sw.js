/*
 * Sokvia service worker — minimal, network-first.
 *
 * Purpose: provide a useful offline state for the installed Android (TWA) app
 * and for browser installs. It deliberately does NOT cache the app shell,
 * API responses, media, or WebSocket traffic — the app stays fully
 * internet-dependent and always talks to the live backend.
 */
const OFFLINE_URL = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open('sokvia-offline-v1').then((cache) => cache.add(OFFLINE_URL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== 'sokvia-offline-v1').map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  // Never intercept API calls, media, uploads, or the WebSocket endpoint.
  const url = new URL(request.url);
  if (request.headers.get('accept')?.includes('text/event-stream')) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws') || url.pathname.startsWith('/wss')) return;

  // Navigations: network first, fall back to the offline page only when the
  // network is unreachable. Anything the server actually returns (including
  // SPA routes) is passed straight through.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => response)
        .catch(() =>
          caches.match(OFFLINE_URL).then(
            (cached) =>
              cached ||
              new Response(
                '<!doctype html><meta charset="utf-8"><title>Sokvia — You\'re offline</title><body style="background:#101724;color:#e8edf7;font-family:system-ui;display:grid;place-items:center;min-height:100vh;margin:0"><div style="text-align:center;padding:24px"><h1>You\'re offline</h1><p>Check your connection and try again.</p><button onclick="location.reload()" style="border:0;border-radius:12px;background:#004ffb;color:#fff;font:inherit;font-weight:600;padding:12px 22px">Try again</button></div>',
                { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
              )
          )
        )
    );
  }
  // All other GET requests (JS/CSS/images): default browser behaviour,
  // always fetched fresh from the network so updates deploy instantly.
});

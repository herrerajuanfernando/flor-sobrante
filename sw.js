// Copia local para abrir sin señal. Primero la red (sin caché HTTP) y, si falla, la copia guardada.
const PREFIJO = 'flor-sobrante-';          // solo borra sus propias cachés
const CACHE = PREFIJO + 'v21';
const ARCHIVOS = ['./', './index.html', './estilos.css', './config.js', './catalogos.js', './logica.js', './app.js', './logo.png',
  './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(k => Promise.all(k.filter(x => x.startsWith(PREFIJO) && x !== CACHE).map(x => caches.delete(x))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) return;
  e.respondWith(fetch(r, {cache: 'no-store'})
    .then(resp => { if (resp.ok) { const copia = resp.clone(); caches.open(CACHE).then(c => c.put(r, copia)); } return resp; })
    .catch(() => caches.match(r, {ignoreSearch: true}).then(m => m || caches.match('./index.html'))));
});

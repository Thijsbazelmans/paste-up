// Offline mode. The app's own files: network first, so a new version shows up as
// soon as there is a connection, with the cache as the fallback. Files from
// elsewhere (the cut-out model) never change, so they come from the cache first.
const CACHE = 'paste-up-v4';
const MODELS = 'paste-up-models'; // kept across updates: about 45 MB
const SHELL = [
  './',
  'index.html',
  'app.css',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'js/main.js',
  'js/editor.js',
  'js/doc.js',
  'js/images.js',
  'js/render.js',
  'js/clips.js',
  'js/effects.js',
  'js/text.js',
  'js/cut.js',
  'js/subject.js',
  'js/history.js',
  'js/store.js',
  'js/icons.js',
  'js/theme.js',
  'fonts/pixelify-sans-400.woff2',
  'fonts/pixelify-sans-700.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('paste-up-') && k !== CACHE && k !== MODELS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('./'))),
    );
  } else if (url.hostname.endsWith('jsdelivr.net') || url.hostname.endsWith('huggingface.co') || url.hostname.endsWith('hf.co')) {
    e.respondWith(
      caches.open(MODELS).then(async (c) => {
        const hit = await c.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) c.put(req, res.clone());
        return res;
      }),
    );
  }
});

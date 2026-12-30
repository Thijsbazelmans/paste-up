// Offline mode. The app's own files: network first, so a new version shows up as
// soon as there is a connection, with the cache as the fallback. The typefaces in
// fonts/more and files from elsewhere (the cut-out model) never change, so they come
// from the cache first, and are only fetched when they are used.
const CACHE = 'paste-up-v6';
const MODELS = 'paste-up-models'; // kept across updates: about 45 MB
const FONTS = 'paste-up-fonts'; // the typefaces picked so far; kept across updates too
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
  'js/samples.js',
  'js/wheel.js',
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
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('paste-up-') && ![CACHE, MODELS, FONTS].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// What never changes comes from its cache, and goes into it the first time.
async function kept(name, req) {
  const c = await caches.open(name);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) c.put(req, res.clone());
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin && url.pathname.endsWith('.woff2') && url.pathname.includes('/fonts/more/')) {
    e.respondWith(kept(FONTS, req));
  } else if (url.origin === location.origin) {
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
    e.respondWith(kept(MODELS, req));
  }
});

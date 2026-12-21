// Everything is kept on the device, in IndexedDB.
//   projects: { id, name, page: {w, h, bg}, objects: [...], created, updated }
//   assets:   { id, kind: 'image'|'matte', original: Blob, work: Blob, w, h, abox }
//   thumbs:   Blob keyed by project id
const DB_NAME = 'paste-up';
let opening;

function db() {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const d = req.result;
      d.createObjectStore('projects', { keyPath: 'id' });
      d.createObjectStore('assets', { keyPath: 'id' });
      d.createObjectStore('thumbs');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return opening;
}

async function run(name, mode, fn) {
  const t = (await db()).transaction(name, mode);
  const out = fn(t.objectStore(name));
  await new Promise((resolve, reject) => {
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
  return out instanceof IDBRequest ? out.result : out;
}

const table = (name) => ({
  all: () => run(name, 'readonly', (s) => s.getAll()),
  keys: () => run(name, 'readonly', (s) => s.getAllKeys()),
  get: (id) => run(name, 'readonly', (s) => s.get(id)),
  put: (value, key) => run(name, 'readwrite', (s) => (key === undefined ? s.put(value) : s.put(value, key))),
  remove: (id) => run(name, 'readwrite', (s) => s.delete(id)),
});

export const projects = table('projects');
export const assets = table('assets');
export const thumbs = table('thumbs');

export const uid = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);

// Ask the browser not to clear our storage when space runs low.
export function persist() {
  navigator.storage?.persist?.().catch(() => {});
}

// Pictures no saved project uses any more.
export async function collectGarbage() {
  const used = new Set();
  for (const p of await projects.all()) {
    for (const o of p.objects) {
      used.add(o.asset);
      if (o.matte) used.add(o.matte);
    }
  }
  for (const id of await assets.keys()) if (!used.has(id)) await assets.remove(id);
}

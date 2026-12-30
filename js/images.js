// Pictures: importing, decoding, and the small alpha maps used to tell
// whether a tap landed on a picture or on its transparent background.
import { assets, uid } from './store.js';

export const WORK_MAX = 2048; // longest side of the copy we edit with
const ALPHA_MAX = 256; // longest side of the alpha map

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

// iOS keeps canvas memory around until the canvas is shrunk.
// Can this device make a canvas of this size? Every iPhone can up to 4096 × 4096.
export function canHold(w, h) {
  if (w * h <= 4096 * 4096) return true;
  const c = canvas(w, h);
  try {
    const x = c.getContext('2d');
    x.fillRect(w - 1, h - 1, 1, 1);
    return x.getImageData(w - 1, h - 1, 1, 1).data[3] === 255;
  } catch {
    return false;
  } finally {
    release(c);
  }
}

export function release(c) {
  c.width = c.height = 1;
}

export function toBlob(c, type = 'image/png', quality = 0.92) {
  return new Promise((resolve, reject) =>
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the picture.'))), type, quality));
}

// An <img> decodes HEIC, follows EXIF rotation and is cheap for the browser to draw.
export async function loadImage(blob) {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  try {
    await img.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error('This file is not a picture this browser can open.');
  }
  return img;
}

export const freeImage = (img) => URL.revokeObjectURL(img.src);

export function alphaMap(source, sw, sh) {
  const k = Math.min(1, ALPHA_MAX / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * k));
  const h = Math.max(1, Math.round(sh * k));
  const c = canvas(w, h);
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(source, 0, 0, w, h);
  const data = x.getImageData(0, 0, w, h).data;
  release(c);
  const a = new Uint8Array(w * h);
  let has = false;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let i = 0; i < w; i++) {
      const v = data[(y * w + i) * 4 + 3];
      a[y * w + i] = v;
      if (v < 250) has = true;
      if (v > 16) {
        if (i < x0) x0 = i;
        if (i > x1) x1 = i;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  const box = x1 < 0 ? [0, 0, 1, 1] : [x0 / w, y0 / h, (x1 + 1) / w, (y1 + 1) / h];
  return { w, h, a, has, box };
}

export function alphaAt(map, u, v) {
  if (!map || u < 0 || v < 0 || u >= 1 || v >= 1) return 0;
  return map.a[Math.floor(v * map.h) * map.w + Math.floor(u * map.w)];
}

const baseName = (name = '') => name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim();

// Store a picture: the original as it came, plus a copy at most WORK_MAX wide.
export async function importBlob(blob, name, id = uid()) {
  const img = await loadImage(blob);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const k = Math.min(1, WORK_MAX / Math.max(w, h));
  const c = canvas(w * k, h * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  freeImage(img);
  const map = alphaMap(c, c.width, c.height);
  const plain = k === 1 && (blob.type === 'image/png' || blob.type === 'image/jpeg');
  const work = plain ? blob : await toBlob(c, map.has ? 'image/png' : 'image/jpeg', 0.92);
  release(c);
  await assets.put({ id, kind: 'image', original: blob, work, w, h, abox: map.box });
  return { id, w, h, abox: map.box, name: baseName(name) || 'Picture' };
}

// Decoded pictures for drawing. Drawing is synchronous, so tex() returns null
// while a picture loads and calls onReady when it is there.
const entries = new Map();
let onReady = () => {};
export function whenReady(fn) {
  onReady = fn;
}

export function tex(id) {
  if (!id) return null;
  let e = entries.get(id);
  if (!e) {
    e = { state: 'loading' };
    entries.set(id, e);
    load(id, e);
  }
  return e.state === 'ready' ? e : null;
}

async function load(id, e) {
  try {
    const rec = await assets.get(id);
    if (!rec) throw new Error(`Picture ${id} is missing.`);
    const img = await loadImage(rec.work);
    Object.assign(e, { img, w: rec.w, h: rec.h, abox: rec.abox, kind: rec.kind });
    e.alpha = alphaMap(img, img.naturalWidth, img.naturalHeight);
    e.state = 'ready';
  } catch (err) {
    console.error(err);
    e.state = 'error';
  }
  onReady();
}

// Resolves with the decoded picture (or null if it could not be loaded).
export function ready(id) {
  return new Promise((resolve) => {
    const check = () => {
      const t = tex(id);
      if (t || entries.get(id)?.state === 'error') resolve(t);
      else setTimeout(check, 30);
    };
    check();
  });
}

export function forget(id) {
  const e = entries.get(id);
  if (e?.img) freeImage(e.img);
  entries.delete(id);
}

// The picture to draw for an object: its image, with the subject matte applied.
const masked = new Map();
export function objectTexture(o) {
  const t = tex(o.asset);
  if (!t) return null;
  if (!o.matte) return t.img;
  const m = tex(o.matte);
  if (!m) return null;
  const key = `${o.asset}|${o.matte}`;
  let c = masked.get(key);
  if (!c) {
    c = canvas(t.img.naturalWidth, t.img.naturalHeight);
    const x = c.getContext('2d');
    x.drawImage(t.img, 0, 0);
    x.globalCompositeOperation = 'destination-in';
    x.drawImage(m.img, 0, 0, c.width, c.height);
    masked.set(key, c);
  }
  return c;
}

// Is the object's picture solid at (u, v), 0..1 across the picture?
export function solidAt(o, u, v) {
  // text is easiest to catch by its whole box
  if (o.type === 'text') return true;
  const t = tex(o.asset);
  if (!t) return true;
  // and so are words that were made into a picture
  if (!o.boxed && alphaAt(t.alpha, u, v) < 24) return false;
  if (o.matte) {
    const m = tex(o.matte);
    if (m && alphaAt(m.alpha, u, v) < 24) return false;
  }
  return true;
}

// The part of the picture that has anything in it, 0..1.
export function solidBox(o) {
  if (o.type === 'text') return [0, 0, 1, 1];
  const t = tex(o.asset);
  let box = t?.abox || [0, 0, 1, 1];
  if (o.matte) {
    const m = tex(o.matte);
    if (m?.abox) box = intersect(box, m.abox);
  }
  return box;
}

export function intersect(a, b) {
  const r = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  return r[2] > r[0] && r[3] > r[1] ? r : a;
}

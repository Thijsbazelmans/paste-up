// How a layer looks: its tone (black and white, high contrast) and its edges
// (a paper margin, plain or torn, and a shadow under it). All of it is worked out
// in the layer's own units, so it turns, flips and scales with the layer.
import { canvas, release } from './images.js';
import { clipCuts } from './clips.js';

// ---- tone ----

export const TONES = [
  { id: null, label: 'Colour' },
  { id: 'bw', label: 'B&W' },
  { id: 'contrast', label: 'Contrast' },
];

// Grey levels: plain luminance, or for high contrast stretched between the
// picture's own darks and lights and pushed apart, like a photocopy.
const luts = new Map();
export function toneLut(o, sample) {
  const key = `${o.asset || 'text'}|${o.matte || ''}|${o.tone}`;
  if (luts.has(key)) return luts.get(key);
  const lut = new Uint8ClampedArray(256);
  let lo = 0;
  let hi = 255;
  if (o.tone === 'contrast' && sample && o.type !== 'text') {
    const w = sample.naturalWidth || sample.width;
    const h = sample.naturalHeight || sample.height;
    const k = Math.min(1, 256 / Math.max(w, h));
    const c = canvas(w * k, h * k);
    const x = c.getContext('2d');
    x.drawImage(sample, 0, 0, c.width, c.height);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    const hist = new Uint32Array(256);
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 128) continue;
      hist[(d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8]++;
      n++;
    }
    release(c);
    let seen = 0;
    lo = -1;
    for (let v = 0; v < 256; v++) {
      seen += hist[v];
      if (lo < 0 && seen > n * 0.03) lo = v;
      if (seen > n * 0.97) {
        hi = v;
        break;
      }
    }
    if (hi - lo < 16) [lo, hi] = [0, 255];
  }
  for (let v = 0; v < 256; v++) {
    let t = Math.min(1, Math.max(0, (v - lo) / Math.max(1, hi - lo)));
    if (o.tone === 'contrast') t = t < 0.5 ? 0.5 * (2 * t) ** 2.4 : 1 - 0.5 * (2 - 2 * t) ** 2.4;
    lut[v] = Math.round(t * 255);
  }
  luts.set(key, lut);
  return lut;
}

// Grey a canvas in place, a band at a time to keep memory down.
export function applyTone(c, lut) {
  const x = c.getContext('2d');
  for (let y = 0; y < c.height; y += 256) {
    const h = Math.min(256, c.height - y);
    const d = x.getImageData(0, y, c.width, h);
    const a = d.data;
    for (let i = 0; i < a.length; i += 4) {
      const v = lut[(a[i] * 77 + a[i + 1] * 150 + a[i + 2] * 29) >> 8];
      a[i] = a[i + 1] = a[i + 2] = v;
    }
    x.putImageData(d, 0, y);
  }
}

const toned = new WeakMap();
export function toneTexture(o, img) {
  if (!o.tone) return img;
  const had = toned.get(img);
  if (had?.tone === o.tone) return had.canvas;
  if (had) release(had.canvas);
  const c = canvas(img.naturalWidth || img.width, img.naturalHeight || img.height);
  c.getContext('2d').drawImage(img, 0, 0);
  applyTone(c, toneLut(o, img));
  toned.set(img, { tone: o.tone, canvas: c });
  return c;
}

// ---- edges ----

// An edge is clean (cut with scissors) or torn, as wide as the layer's `edgeW`, in
// points (1/72 inch, like a stroke). A shadow falls away from the light; `shadowA` is
// where the light comes from, in degrees counter-clockwise from the right, as in
// Photoshop (120: from the top left, the shadow falls down and to the right).
// Page pixels are 300 to the inch.
export const PT = 300 / 72;
export const EDGES = [
  { id: null, label: 'None' },
  { id: 'clean', label: 'Clean', width: 2 },
  { id: 'torn', label: 'Torn', width: 6 },
];
export const EDGE_RANGE = { min: 0.5, max: 12, step: 0.5 };
export const SHADOWS = [
  { id: null, label: 'None' },
  { id: 'close', label: 'Close', dist: 6, blur: 1.5, alpha: 0.6 },
  { id: 'soft', label: 'Soft', dist: 16, blur: 22, alpha: 0.4 },
];
export const LIGHT = 120;
export const PAPER = '#fbfaf5';

// pages made before the sliders: thin and thick were clean edges of a fixed width
const OLD_EDGES = { thin: ['clean', 3], thick: ['clean', 6.5] };

// The kind of edge, its width in points and in page pixels; null for none.
export function edgeOf(o) {
  if (!o.edge) return null;
  const [id, w] = OLD_EDGES[o.edge] || [o.edge, null];
  const kind = EDGES.find((e) => e.id === id && e.id);
  if (!kind) return null;
  const pt = o.edgeW ?? w ?? kind.width;
  return { id, torn: id === 'torn', pt, width: pt * PT };
}

// The shadow's offset in page pixels, its softness and strength; null for none.
export function shadowOf(o) {
  const kind = SHADOWS.find((s) => s.id === o.shadow && s.id);
  if (!kind) return null;
  const a = ((o.shadowA ?? LIGHT) * Math.PI) / 180;
  return { ...kind, angle: o.shadowA ?? LIGHT, dx: -Math.cos(a) * kind.dist, dy: Math.sin(a) * kind.dist };
}

// A number for each picture canvas, so a key can say which one an edge was made from.
const ids = new WeakMap();
let nextId = 1;
const idOf = (img) => {
  if (!ids.has(img)) ids.set(img, nextId++);
  return ids.get(img);
};
const cutsKey = (o) => o.cuts.map((c) => `${c.mode}${c.pts.join(',')}`).join(';');

// Grow a shape by r pixels: stamp it in a ring of directions, halving the reach
// each round, so the rounds add up to r without gaps.
function dilate(src, r) {
  let a = canvas(src.width, src.height);
  let b = canvas(src.width, src.height);
  a.getContext('2d').drawImage(src, 0, 0);
  for (let reach = r / 2, left = r; left > 0.5; reach = Math.max(0.5, left / 2)) {
    const step = Math.min(reach, left);
    const x = b.getContext('2d');
    x.clearRect(0, 0, b.width, b.height);
    x.drawImage(a, 0, 0);
    const n = 12;
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      x.drawImage(a, step * Math.cos(t), step * Math.sin(t));
    }
    [a, b] = [b, a];
    left -= step;
  }
  release(b);
  return a;
}

// Smooth noise in the layer's units, the same at any size it is drawn.
function noise(seed) {
  const hash = (x, y) => {
    let h = (x * 374761393 + y * 668265263 + seed * 982451653) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const fade = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const u = fade(x - xi);
    const v = fade(y - yi);
    const a = hash(xi, yi);
    const b = hash(xi + 1, yi);
    const c = hash(xi, yi + 1);
    const d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

const seedOf = (id) => [...String(id)].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7);

// How far each pixel is from the shape, in thirds of a pixel: one chamfer pass
// down the canvas and one back up.
function distances(a, W, H) {
  const far = 1e9;
  const d = new Int32Array(W * H);
  for (let i = 0; i < W * H; i++) d[i] = a[i * 4 + 3] >= 128 ? 0 : far;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let v = d[i];
      if (!v) continue;
      if (x > 0) v = Math.min(v, d[i - 1] + 3);
      if (y > 0) {
        v = Math.min(v, d[i - W] + 3);
        if (x > 0) v = Math.min(v, d[i - W - 1] + 4);
        if (x < W - 1) v = Math.min(v, d[i - W + 1] + 4);
      }
      d[i] = v;
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      let v = d[i];
      if (!v) continue;
      if (x < W - 1) v = Math.min(v, d[i + 1] + 3);
      if (y < H - 1) {
        v = Math.min(v, d[i + W] + 3);
        if (x < W - 1) v = Math.min(v, d[i + W + 1] + 4);
        if (x > 0) v = Math.min(v, d[i + W - 1] + 4);
      }
      d[i] = v;
    }
  }
  return d;
}

// A torn margin: as wide as `width` (layer units) at most, a third of it at least,
// wandering slowly along the outline, with fibres at the very edge. The noise is
// in the layer's units, so the tear stays the same when zoomed or saved.
function tear(c, o, k, pad, width) {
  const W = c.width;
  const H = c.height;
  const x = c.getContext('2d');
  const im = x.getImageData(0, 0, W, H);
  const a = im.data;
  const d = distances(a, W, H);
  const seed = seedOf(o.id);
  const slow = noise(seed);
  const mid = noise(seed + 1);
  const fibre = noise(seed + 2);
  const s1 = 1 / (width * 2.5);
  const s2 = 1 / (width * 0.6);
  const s3 = 1 / (width * 0.1);
  const R = width * k;
  const [r, g, b] = [0xfb, 0xfa, 0xf5];
  for (let y = 0; y < H; y++) {
    const ly = y / k - pad;
    for (let xx = 0; xx < W; xx++) {
      const i = y * W + xx;
      const j = i * 4;
      const dist = d[i] / 3;
      let alpha = 255;
      if (dist > R + 1) alpha = 0;
      else if (dist > 0) {
        const lx = xx / k - pad;
        const n = 0.62 * slow(lx * s1, ly * s1) + 0.28 * mid(lx * s2, ly * s2) + 0.1 * fibre(lx * s3, ly * s3);
        const t = R * (0.3 + 0.7 * n) - dist + 0.5;
        alpha = t >= 1 ? 255 : t <= 0 ? 0 : Math.round(t * 255);
      }
      a[j] = r;
      a[j + 1] = g;
      a[j + 2] = b;
      a[j + 3] = alpha;
    }
  }
  x.putImageData(im, 0, 0);
}

let filterBlur = null;
function canFilterBlur() {
  if (filterBlur !== null) return filterBlur;
  try {
    const c = canvas(9, 1);
    const x = c.getContext('2d');
    x.filter = 'blur(2px)';
    x.fillRect(4, 0, 1, 1);
    filterBlur = x.getImageData(1, 0, 1, 1).data[3] > 0;
  } catch {
    filterBlur = false;
  }
  return filterBlur;
}

// Soften a canvas by about r pixels: a blur filter where there is one, else
// shrinking and growing it back, which comes out much the same for a shadow.
function blur(c, r) {
  if (r < 0.75) return c;
  const out = canvas(c.width, c.height);
  const x = out.getContext('2d');
  if (canFilterBlur()) {
    x.filter = `blur(${r / 2}px)`;
    x.drawImage(c, 0, 0);
    return out;
  }
  const f = Math.max(1, r / 2);
  const small = canvas(c.width / f, c.height / f);
  const sx = small.getContext('2d');
  sx.imageSmoothingQuality = 'high';
  sx.drawImage(c, 0, 0, small.width, small.height);
  x.imageSmoothingQuality = 'high';
  x.drawImage(small, 0, 0, out.width, out.height);
  release(small);
  return out;
}

function fill(c, color) {
  const x = c.getContext('2d');
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = color;
  x.fillRect(0, 0, c.width, c.height);
  x.globalCompositeOperation = 'source-over';
  return c;
}

function freeLayers(l) {
  if (!l) return;
  if (l.edge) release(l.edge);
  if (l.shadow) release(l.shadow);
}

// The margin and shadow layers for a layer, at `need` pixels to its unit and at
// most `max` pixels across. Kept in `cache` by layer; while `live` (a finger is
// down), an older version is good enough.
export function edgeLayers(o, img, need, { cache, live = false, max = 1536 }) {
  const e = edgeOf(o);
  const sh = shadowOf(o);
  if (!e && !sh) return null;
  const border = e ? e.width / o.s : 0;
  const soft = sh ? sh.blur / o.s : 0;
  const pad = border * 1.1 + soft * 1.6 + 2 / need;
  // in steps of √2, at least as sharp as shown, so a thin edge stays crisp
  let k = 2 ** (Math.ceil(Math.log2(need) * 2) / 2);
  k = Math.min(k, max / (Math.max(o.w, o.h) + 2 * pad));
  const key = [e?.id, e?.pt, o.shadow, o.w, o.h, o.s.toFixed(3), k.toFixed(4), idOf(img), cutsKey(o)].join('|');
  const had = cache.get(o.id);
  if (had && (had.key === key || live)) return had;

  const W = Math.ceil((o.w + 2 * pad) * k);
  const H = Math.ceil((o.h + 2 * pad) * k);
  // the layer's shape: its picture with the cuts, in one colour
  const shape = canvas(W, H);
  const x = shape.getContext('2d');
  x.save();
  x.setTransform(k, 0, 0, k, (pad + o.w / 2) * k, (pad + o.h / 2) * k);
  clipCuts(x, o);
  x.drawImage(img, -o.w / 2, -o.h / 2, o.w, o.h);
  x.restore();
  fill(shape, PAPER);

  let edge = null;
  if (e) {
    if (e.torn) {
      edge = canvas(W, H);
      edge.getContext('2d').drawImage(shape, 0, 0);
      tear(edge, o, k, pad, border);
    } else edge = dilate(shape, border * k);
  }
  let shadow = null;
  if (sh) {
    const caster = canvas(W, H);
    caster.getContext('2d').drawImage(edge || shape, 0, 0);
    fill(caster, '#000000');
    shadow = blur(caster, soft * k);
    if (shadow !== caster) release(caster);
  }
  release(shape);
  const layers = { key, pad, k, W, H, edge, shadow };
  if (had) freeLayers(had);
  cache.set(o.id, layers);
  return layers;
}

export function clearEdges(cache) {
  for (const l of cache.values()) freeLayers(l);
  cache.clear();
}

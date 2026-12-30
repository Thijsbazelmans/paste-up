// The document: a page and the objects on it, plus the geometry to go with it.
//
// An object is one picture on the page:
//   { id, asset, name, w, h,        picture size in its own units (original pixels)
//     x, y, s, r, fx, fy,           centre on the page, scale, rotation (radians), flips
//     hidden, cuts, matte, clip }
// cuts:  [{ mode: 'keep'|'remove', shape, frame, pts: [u0, v0, u1, v1, ...] }], u and v 0..1
//        across the picture. What shows: inside any keep shape, outside every remove
//        shape. shape is rect|ellipse|free|poly; rect, ellipse and free have
//        a frame [u0, v0, u1, v1, u3, v3] (three corners) that they are adjusted by.
// matte: asset id of a subject mask (an alpha image the size of the picture), or null
// clip:  { to: objectId, invert } shows the object only inside (or outside) another one
import { uid } from './store.js';
import { solidAt, solidBox, intersect } from './images.js';

// Page sizes in pixels at 300 dpi; the story size is for phone screens.
export const PAGES = {
  a5: { label: 'A5 portrait', note: 'The zine page', w: 1748, h: 2480 },
  a5l: { label: 'A5 landscape', note: 'A zine spread is two of these', w: 2480, h: 1748 },
  a4: { label: 'A4 portrait', w: 2480, h: 3508 },
  p4x5: { label: '4 × 5', note: '8 × 10 inches', w: 2400, h: 3000 },
  square: { label: '1 × 1', note: 'Square, 8 × 8 inches', w: 2400, h: 2400 },
  story: { label: 'Story', note: '9:16, for a phone screen', w: 1440, h: 2560 },
};

// Any other size: page.size is 'custom', with its own w and h.
export const DPI = 300;
const SIDE = [DPI / 2, 8192];
const AREA = 17.5e6; // 11 × 17 inches and A3 just fit

// What is wrong with a page of w by h pixels, or null.
export function sizeProblem(w, h) {
  if (!(w > 0 && h > 0)) return 'Fill in a width and a height.';
  if (Math.min(w, h) < SIDE[0]) return `Too small: at least ${SIDE[0]} pixels, half an inch, each way.`;
  if (Math.max(w, h) > SIDE[1] || w * h > AREA) return 'Too big for a phone. 11 × 17 inches just fits.';
  return null;
}

export const BACKGROUNDS = [
  { id: 'white', label: 'White', color: '#ffffff' },
  { id: 'newsprint', label: 'Newsprint', color: '#eee8da' },
  { id: 'kraft', label: 'Kraft', color: '#c9a77c' },
  { id: 'black', label: 'Black', color: '#141414' },
  { id: 'none', label: 'Transparent', color: null },
];

export const bgColor = (page) => BACKGROUNDS.find((b) => b.id === page.bg)?.color ?? '#ffffff';

// size: a key of PAGES, or 'custom' with { w, h }
export function newProject(size = 'a5', name, own = null) {
  const p = (size === 'custom' && own) || PAGES[size] || PAGES.a5;
  const now = Date.now();
  return { id: uid(), name: name || 'Untitled page', page: { size, w: p.w, h: p.h, bg: 'white' }, objects: [], created: now, updated: now };
}

export function newObject(asset, at, page) {
  const box = asset.abox || [0, 0, 1, 1];
  const vw = (box[2] - box[0]) * asset.w;
  const vh = (box[3] - box[1]) * asset.h;
  const s = Math.min((page.w * 0.6) / vw, (page.h * 0.6) / vh);
  // put the visible part, not the whole picture, at the given point
  const cx = ((box[0] + box[2]) / 2 - 0.5) * asset.w * s;
  const cy = ((box[1] + box[3]) / 2 - 0.5) * asset.h * s;
  return {
    id: uid(), asset: asset.id, name: asset.name, w: asset.w, h: asset.h,
    x: at[0] - cx, y: at[1] - cy, s, r: 0, fx: false, fy: false,
    hidden: false, cuts: [], matte: null, clip: null,
  };
}

const sign = (flip) => (flip ? -1 : 1);

// page → the object's own units, centred on the picture
export function toLocal(o, px, py) {
  const dx = px - o.x;
  const dy = py - o.y;
  const c = Math.cos(o.r);
  const s = Math.sin(o.r);
  return [(dx * c + dy * s) / (o.s * sign(o.fx)), (-dx * s + dy * c) / (o.s * sign(o.fy))];
}

export function toPage(o, lx, ly) {
  const sx = lx * o.s * sign(o.fx);
  const sy = ly * o.s * sign(o.fy);
  const c = Math.cos(o.r);
  const s = Math.sin(o.r);
  return [o.x + sx * c - sy * s, o.y + sx * s + sy * c];
}

export const uvToPage = (o, u, v) => toPage(o, (u - 0.5) * o.w, (v - 0.5) * o.h);

export function pageToUv(o, px, py) {
  const [lx, ly] = toLocal(o, px, py);
  return [lx / o.w + 0.5, ly / o.h + 0.5];
}

export function inPoly(pts, u, v) {
  let inside = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const xi = pts[i], yi = pts[i + 1], xj = pts[j], yj = pts[j + 1];
    if (yi > v !== yj > v && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function polyBox(pts) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) {
    x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]);
    y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]);
  }
  return [Math.max(0, x0), Math.max(0, y0), Math.min(1, x1), Math.min(1, y1)];
}

// Inside any 'keep' shape (or there are none), and outside every 'remove' shape.
export function insideCuts(o, u, v) {
  let keeps = false;
  let kept = false;
  for (const c of o.cuts) {
    const inside = inPoly(c.pts, u, v);
    if (c.mode === 'remove') {
      if (inside) return false;
    } else {
      keeps = true;
      kept ||= inside;
    }
  }
  return !keeps || kept;
}

// Does a point on the page land on the visible part of the object?
export function hits(o, px, py) {
  const [u, v] = pageToUv(o, px, py);
  if (u < 0 || v < 0 || u > 1 || v > 1) return false;
  return insideCuts(o, u, v) && solidAt(o, u, v);
}

// The visible part of the object, as [u0, v0, u1, v1].
export function visibleBox(o) {
  let keep = null;
  for (const c of o.cuts) {
    if (c.mode === 'remove') continue;
    const b = polyBox(c.pts);
    keep = keep ? [Math.min(keep[0], b[0]), Math.min(keep[1], b[1]), Math.max(keep[2], b[2]), Math.max(keep[3], b[3])] : b;
  }
  return keep ? intersect(solidBox(o), keep) : solidBox(o);
}

// Corners of the visible part on the page, clockwise from top left.
export function corners(o) {
  const [u0, v0, u1, v1] = visibleBox(o);
  return [uvToPage(o, u0, v0), uvToPage(o, u1, v0), uvToPage(o, u1, v1), uvToPage(o, u0, v1)];
}

export function centre(o) {
  const [u0, v0, u1, v1] = visibleBox(o);
  return uvToPage(o, (u0 + u1) / 2, (v0 + v1) / 2);
}

// Scale by k and turn by da around a pivot that moves from p0 to p1.
export function transformed(o0, k, da, p0, p1) {
  const dx = o0.x - p0[0];
  const dy = o0.y - p0[1];
  const c = Math.cos(da);
  const s = Math.sin(da);
  return { x: p1[0] + k * (dx * c - dy * s), y: p1[1] + k * (dx * s + dy * c), s: o0.s * k, r: o0.r + da };
}

export const byId = (doc, id) => doc.objects.find((o) => o.id === id) || null;

// A clipped object only shows inside (or outside) the object it is clipped to.
function clipShows(doc, o, px, py) {
  const t = o.clip && byId(doc, o.clip.to);
  return !t || hits(t, px, py) !== Boolean(o.clip.invert);
}

export function topAt(doc, px, py) {
  for (let i = doc.objects.length - 1; i >= 0; i--) {
    const o = doc.objects[i];
    // a touch goes through a locked layer to what is under it
    if (!o.hidden && !o.locked && hits(o, px, py) && clipShows(doc, o, px, py)) return o;
  }
  return null;
}

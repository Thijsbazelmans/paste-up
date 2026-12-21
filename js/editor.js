// The editing surface: view (pan and zoom), selection, touch and mouse gestures,
// and every change to the document. The UI around it lives in main.js.
//
// One finger: tap to select, drag an object to move it, drag empty board to pan.
// Two fingers: on the selected object, pinch and turn it; elsewhere, zoom the view.
// Corner handles scale, the knob above turns. A tool (cut, pick) takes over one finger.
import { objectTexture, whenReady, tex } from './images.js';
import { drawObjects, paint } from './render.js';
import { bgColor, corners, centre, topAt, byId, transformed, hits, newObject, PAGES } from './doc.js';
import * as history from './history.js';
import { uid } from './store.js';
import { theme, onTheme, deskCanvas, PX } from './theme.js';

export const E = { doc: null, view: { z: 1, x: 0, y: 0 }, sel: null, tool: null, W: 0, H: 0, dpr: 1 };
let board, stage, ctx, over, octx;
let on = {};
export const colors = {};
let needsFit = false;

export function mount(boardEl, stageEl, handlers) {
  board = boardEl;
  stage = stageEl;
  ctx = stage.getContext('2d');
  // selection and tools go on a second canvas, so the marching ants can march
  // without redrawing every picture
  over = document.createElement('canvas');
  over.className = 'overlay';
  over.setAttribute('aria-hidden', 'true');
  stage.after(over);
  octx = over.getContext('2d');
  on = handlers;
  readColors();
  onTheme(() => {
    readColors();
    checker = veil = null;
    requestDraw();
  });
  new ResizeObserver(resize).observe(board);
  stage.addEventListener('pointerdown', down);
  stage.addEventListener('pointermove', move);
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  stage.addEventListener('wheel', wheel, { passive: false });
  // keep Safari from zooming the whole page
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('visibilitychange', marchAnts);
  whenReady(requestDraw);
}

function readColors() {
  const t = theme();
  Object.assign(colors, { ink: t.ink, paper: t.paper, cut: t.cut });
  shade = null;
}

export function open(doc) {
  E.doc = doc;
  E.sel = null;
  E.tool = null;
  history.reset(doc);
  needsFit = true;
  resize();
  on.select?.(null);
}

export function close() {
  E.doc = null;
  E.sel = null;
  E.tool = null;
  marchAnts();
}

function resize() {
  const r = board.getBoundingClientRect();
  if (!r.width || !r.height) return;
  // keep what was in the middle in the middle: a turned phone, an opened window
  if (E.W && E.doc && !needsFit) {
    E.view.x += (r.width - E.W) / 2;
    E.view.y += (r.height - E.H) / 2;
    updateDesk();
  }
  E.W = r.width;
  E.H = r.height;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  if (dpr !== E.dpr) veil = null;
  E.dpr = dpr;
  stage.width = over.width = Math.round(E.W * E.dpr);
  stage.height = over.height = Math.round(E.H * E.dpr);
  if (needsFit && E.doc) fit();
  requestDraw();
}

export function fit() {
  if (!E.doc || !E.W) return;
  needsFit = false;
  const m = Math.min(28, E.W * 0.06);
  const { w, h } = E.doc.page;
  const z = Math.min((E.W - 2 * m) / w, (E.H - 2 * m) / h);
  E.view = { z, x: (E.W - w * z) / 2, y: (E.H - h * z) / 2 };
  updateDesk();
  requestDraw();
}

export const toPage = ([sx, sy]) => [(sx - E.view.x) / E.view.z, (sy - E.view.y) / E.view.z];
export const toScreen = ([px, py]) => [px * E.view.z + E.view.x, py * E.view.z + E.view.y];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const angle = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

// The desktop pattern is CSS; it moves along with the page, like a pasteboard.
function updateDesk() {
  board.style.setProperty('--ox', `${Math.round(E.view.x)}px`);
  board.style.setProperty('--oy', `${Math.round(E.view.y)}px`);
}

// ---- drawing ----------------------------------------------------------------

let queued = false;
export function requestDraw() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(draw);
}

let checker;
function checkerPattern() {
  if (checker) return checker;
  const c = document.createElement('canvas');
  const n = Math.round(8 * E.dpr);
  c.width = c.height = n * 2;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, n * 2, n * 2);
  x.fillStyle = '#cccccc';
  x.fillRect(0, 0, n, n);
  x.fillRect(n, n, n, n);
  checker = ctx.createPattern(c, 'repeat');
  return checker;
}

// Off the page, pictures are dithered into the desktop: every other pixel of the
// desktop pattern drawn over them, in step with the CSS pattern underneath.
let veil;
function veilPattern() {
  if (!veil) veil = ctx.createPattern(deskCanvas(Math.max(1, Math.round(PX * E.dpr)), true), 'repeat');
  veil.setTransform(new DOMMatrix([1, 0, 0, 1, Math.round(E.view.x) * E.dpr, Math.round(E.view.y) * E.dpr]));
  return veil;
}

function draw() {
  queued = false;
  const { doc, view: v, dpr } = E;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, stage.width, stage.height);
  if (!doc) {
    drawOverlay();
    return;
  }
  const base = [v.z * dpr, 0, 0, v.z * dpr, v.x * dpr, v.y * dpr];
  const sx = Math.round(v.x * dpr);
  const sy = Math.round(v.y * dpr);
  const sw = Math.round((v.x + doc.page.w * v.z) * dpr) - sx;
  const sh = Math.round((v.y + doc.page.h * v.z) * dpr) - sy;

  // the sheet of paper
  const bg = bgColor(doc.page);
  ctx.fillStyle = bg || checkerPattern();
  ctx.fillRect(sx, sy, sw, sh);

  ctx.imageSmoothingQuality = 'high';
  const o = selected();
  // while cutting, the parts already cut away show as a ghost
  if (o && E.tool?.ghost && !o.hidden) {
    const t = tex(o.asset);
    if (t) {
      ctx.setTransform(...base);
      ctx.globalAlpha = 0.28;
      paint(ctx, { ...o, cuts: [] }, t.img);
      ctx.globalAlpha = 1;
    }
  }
  drawObjects(ctx, doc, base, objectTexture);

  // whatever hangs off the page sinks into the desktop
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = veilPattern();
  ctx.beginPath();
  ctx.rect(0, 0, stage.width, stage.height);
  ctx.rect(sx, sy, sw, sh);
  ctx.fill('evenodd');

  // a black frame and a hard shadow, one and two old pixels wide
  const px = Math.max(1, Math.round(PX * dpr));
  ctx.fillStyle = colors.ink;
  ctx.beginPath();
  ctx.rect(sx - px, sy - px, sw + 2 * px, sh + 2 * px);
  ctx.rect(sx, sy, sw, sh);
  ctx.fill('evenodd');
  ctx.fillRect(sx + sw + px, sy + px, 2 * px, sh + px);
  ctx.fillRect(sx + px, sy + sh + px, sw + 2 * px, 2 * px);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cropMarks(Math.round(v.x), Math.round(v.y), Math.round(doc.page.w * v.z), Math.round(doc.page.h * v.z));
  drawOverlay();
}

function cropMarks(x, y, w, h) {
  const gap = 10;
  const len = 14;
  ctx.fillStyle = colors.ink;
  for (const [cx, cy, dx, dy] of [[x, y, -1, -1], [x + w, y, 1, -1], [x + w, y + h, 1, 1], [x, y + h, -1, 1]]) {
    // a short line out from each edge, along the page's edge lines
    ctx.fillRect(dx < 0 ? cx - gap - len : cx + gap, dy < 0 ? cy - PX : cy, len, PX);
    ctx.fillRect(dx < 0 ? cx - PX : cx, dy < 0 ? cy - gap - len : cy + gap, PX, len);
  }
}

// ---- the overlay: selection and tools ----

let antStep = 0;
let antTimer = null;
const still = matchMedia('(prefers-reduced-motion: reduce)');

export const ants = () => antStep;

function marchAnts() {
  const want = Boolean(E.doc && selected()) && !still.matches && document.visibilityState === 'visible';
  if (want && !antTimer) {
    antTimer = setInterval(() => {
      antStep = (antStep + 1) % 8;
      drawOverlay();
    }, 120);
  } else if (!want && antTimer) {
    clearInterval(antTimer);
    antTimer = null;
  }
}

function drawOverlay() {
  if (!octx) return;
  octx.setTransform(1, 0, 0, 1, 0, 0);
  octx.clearRect(0, 0, over.width, over.height);
  marchAnts();
  if (!E.doc) return;
  octx.setTransform(E.dpr, 0, 0, E.dpr, 0, 0);
  octx.imageSmoothingEnabled = false;
  drawSelection(octx);
  E.tool?.draw?.(octx);
}

// A quarter of the pixels in a colour, for see-through fills in 1 bit.
let shade;
export function shadePattern(c) {
  if (shade) return shade;
  const t = document.createElement('canvas');
  t.width = t.height = 2;
  const x = t.getContext('2d');
  x.fillStyle = colors.cut;
  x.fillRect(0, 0, 1, 1);
  shade = c.createPattern(t, 'repeat');
  shade.setTransform(new DOMMatrix([PX, 0, 0, PX, 0, 0]));
  return shade;
}

// Marching ants: a paper line with ink dashes that move along it.
export function antLine(c, pts, { closed = true, color = colors.ink, dash = 4 } = {}) {
  c.save();
  c.lineJoin = 'miter';
  c.beginPath();
  pts.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p)));
  if (closed) c.closePath();
  c.lineWidth = PX;
  c.strokeStyle = colors.paper;
  c.stroke();
  c.setLineDash([dash, dash]);
  c.lineDashOffset = -antStep * (dash / 4);
  c.strokeStyle = color;
  c.stroke();
  c.restore();
}

function handles(o) {
  const cs = corners(o).map(toScreen);
  const ctr = toScreen(centre(o));
  const top = mid(cs[0], cs[1]);
  const dx = top[0] - ctr[0];
  const dy = top[1] - ctr[1];
  const len = Math.hypot(dx, dy) || 1;
  return { cs, ctr, top, knob: [top[0] + (dx / len) * 30, top[1] + (dy / len) * 30] };
}

// the turning knob, in pixels
const KNOB = ['..####..', '.#....#.', '#......#', '#..##..#', '#..##..#', '#......#', '.#....#.', '..####..'];

export function pixelSquare(c, x, y, size, fill) {
  const s = size;
  const x0 = Math.round(x - s / 2);
  const y0 = Math.round(y - s / 2);
  c.fillStyle = colors.paper;
  c.fillRect(x0 - PX, y0 - PX, s + 2 * PX, s + 2 * PX);
  c.fillStyle = colors.ink;
  c.fillRect(x0, y0, s, s);
  if (!fill) {
    c.fillStyle = colors.paper;
    c.fillRect(x0 + PX, y0 + PX, s - 2 * PX, s - 2 * PX);
  }
}

function drawSelection(c) {
  const o = selected();
  if (!o) return;
  const target = o.clip && byId(E.doc, o.clip.to);
  if (target) antLine(c, corners(target).map(toScreen), { dash: 2 });
  const h = handles(o);
  antLine(c, h.cs);
  if (E.tool) return;
  antLine(c, [h.top, h.knob], { closed: false });
  for (const [x, y] of h.cs) pixelSquare(c, x, y, 10, true);
  const kx = Math.round(h.knob[0] - 4 * PX);
  const ky = Math.round(h.knob[1] - 4 * PX);
  KNOB.forEach((row, j) => {
    const a = row.indexOf('#');
    const b = row.lastIndexOf('#');
    c.fillStyle = colors.paper;
    c.fillRect(kx + a * PX, ky + j * PX, (b - a + 1) * PX, PX);
    c.fillStyle = colors.ink;
    [...row].forEach((ch, i) => ch === '#' && c.fillRect(kx + i * PX, ky + j * PX, PX, PX));
  });
}

// ---- gestures -----------------------------------------------------------------

const pointers = new Map();
let g = null; // the gesture in progress
let changed = false; // did it change an object?
let lastTap = { t: 0, p: [0, 0] };

function at(e) {
  const r = stage.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
}

const snapshot = (o) => ({ x: o.x, y: o.y, s: o.s, r: o.r });

// Rotation clicks onto square angles when it comes close.
function snapTurn(r0, da) {
  const r = r0 + da;
  const q = Math.PI / 2;
  const near = Math.round(r / q) * q;
  return Math.abs(r - near) < 0.045 ? da + (near - r) : da;
}

function handleAt(o, p) {
  const h = handles(o);
  if (dist(p, h.knob) < 22) return 'rotate';
  if (h.cs.some((c) => dist(p, c) < 22)) return 'scale';
  return null;
}

function down(e) {
  if (!E.doc || (e.pointerType === 'mouse' && e.button !== 0)) return;
  try {
    stage.setPointerCapture(e.pointerId);
  } catch {
    // synthetic events have no capturable pointer
  }
  pointers.set(e.pointerId, at(e));
  if (pointers.size === 1) startOne(at(e));
  else if (pointers.size === 2) startTwo();
}

function startOne(p) {
  const page = toPage(p);
  g = { start: p, moved: false };
  if (E.tool) {
    g.type = 'tool';
    E.tool.down?.(page, p);
    requestDraw();
    return;
  }
  const o = selected();
  const h = o && handleAt(o, p);
  if (h) {
    const pivot = centre(o);
    const ps = toScreen(pivot);
    Object.assign(g, { type: h, o0: snapshot(o), pivot, ps, d0: Math.max(1, dist(p, ps)), a0: angle(ps, p) });
    return;
  }
  // the selected object can be dragged wherever it shows, even under others
  const hit = o && hits(o, ...page) ? o : topAt(E.doc, ...page);
  if (hit) {
    select(hit.id);
    Object.assign(g, { type: 'move', o0: snapshot(hit) });
    return;
  }
  Object.assign(g, { type: 'pan', v0: { ...E.view } });
}

function startTwo() {
  const [a, b] = [...pointers.values()];
  const c0 = mid(a, b);
  if (g?.type === 'tool') E.tool.cancel?.();
  const o = selected();
  const onObject = !E.tool && o && g && ['move', 'scale', 'rotate'].includes(g.type);
  g = { type: onObject ? 'pinch-object' : 'pinch-view', moved: true, c0, d0: Math.max(10, dist(a, b)), a0: angle(a, b), p0: toPage(c0), v0: { ...E.view } };
  if (onObject) g.o0 = snapshot(o);
}

function move(e) {
  if (!pointers.has(e.pointerId)) return;
  const p = at(e);
  pointers.set(e.pointerId, p);
  if (!g) return;
  if (pointers.size >= 2) {
    twoMove();
    return;
  }
  if (!g.moved && dist(p, g.start) > 5) g.moved = true;
  const o = selected();
  switch (g.type) {
    case 'tool':
      E.tool.move?.(toPage(p), p);
      break;
    case 'pan':
      if (!g.moved) break;
      E.view.x = g.v0.x + p[0] - g.start[0];
      E.view.y = g.v0.y + p[1] - g.start[1];
      updateDesk();
      break;
    case 'move':
      if (!g.moved || !o) break;
      o.x = g.o0.x + (p[0] - g.start[0]) / E.view.z;
      o.y = g.o0.y + (p[1] - g.start[1]) / E.view.z;
      changed = true;
      break;
    case 'scale':
      if (!o) break;
      Object.assign(o, transformed(g.o0, Math.max(0.02, dist(p, g.ps) / g.d0), 0, g.pivot, g.pivot));
      changed = true;
      break;
    case 'rotate':
      if (!o) break;
      Object.assign(o, transformed(g.o0, 1, snapTurn(g.o0.r, angle(g.ps, p) - g.a0), g.pivot, g.pivot));
      changed = true;
      break;
  }
  requestDraw();
}

function twoMove() {
  const [a, b] = [...pointers.values()];
  const c = mid(a, b);
  const k = dist(a, b) / g.d0;
  if (g.type === 'pinch-object') {
    const o = selected();
    if (!o) return;
    const da = snapTurn(g.o0.r, angle(a, b) - g.a0);
    Object.assign(o, transformed(g.o0, k, da, g.p0, toPage(c)));
    changed = true;
  } else if (g.type === 'pinch-view') {
    const z = clampZoom(g.v0.z * k);
    E.view = { z, x: c[0] - g.p0[0] * z, y: c[1] - g.p0[1] * z };
    updateDesk();
  }
  requestDraw();
}

function up(e) {
  if (!pointers.has(e.pointerId)) return;
  const p = pointers.get(e.pointerId);
  pointers.delete(e.pointerId);
  if (g) {
    if (g.type.startsWith('pinch')) {
      if (pointers.size === 1) {
        // carry on with the finger that stays
        const rest = [...pointers.values()][0];
        const o = selected();
        if (g.type === 'pinch-object' && o) g = { type: 'move', start: rest, moved: true, o0: snapshot(o) };
        else if (E.tool) g = { type: 'idle', start: rest, moved: true };
        else g = { type: 'pan', start: rest, moved: true, v0: { ...E.view } };
      }
    } else if (pointers.size === 0) {
      if (g.type === 'tool' && e.type === 'pointerup') E.tool.up?.(toPage(p), p, g.moved);
      else if (g.type === 'tool') E.tool.cancel?.();
      else if (g.type === 'pan' && !g.moved && e.type === 'pointerup') tapEmpty(p);
    }
  }
  if (pointers.size === 0) {
    g = null;
    if (changed) {
      changed = false;
      commit();
    }
  }
  requestDraw();
}

function tapEmpty(p) {
  const now = performance.now();
  if (now - lastTap.t < 320 && dist(p, lastTap.p) < 30) {
    fit();
    lastTap.t = 0;
  } else {
    select(null);
    lastTap = { t: now, p };
  }
}

const clampZoom = (z) => Math.min(8, Math.max(0.02, z));

function wheel(e) {
  e.preventDefault();
  if (!E.doc) return;
  if (e.ctrlKey || e.metaKey) zoomAt(at(e), Math.exp(-e.deltaY * 0.01));
  else {
    E.view.x -= e.deltaX;
    E.view.y -= e.deltaY;
    updateDesk();
  }
  requestDraw();
}

function zoomAt(p, k) {
  const page = toPage(p);
  const z = clampZoom(E.view.z * k);
  E.view = { z, x: p[0] - page[0] * z, y: p[1] - page[1] * z };
  updateDesk();
}

// ---- changes -----------------------------------------------------------------

export const selected = () => (E.doc && E.sel ? byId(E.doc, E.sel) : null);

export function select(id) {
  if (E.sel === id) return;
  E.sel = id;
  on.select?.(selected());
  requestDraw();
}

export function commit() {
  if (history.commit(E.doc)) {
    E.doc.updated = Date.now();
    on.change?.();
  }
  on.select?.(selected());
  requestDraw();
}

export function setTool(tool) {
  E.tool = tool;
  requestDraw();
}

// The middle of what is on screen, kept on the page.
function viewCentre() {
  const [x, y] = toPage([E.W / 2, E.H / 2]);
  const { w, h } = E.doc.page;
  return [Math.min(w * 0.85, Math.max(w * 0.15, x)), Math.min(h * 0.85, Math.max(h * 0.15, y))];
}

export function addObjects(list) {
  let [x, y] = viewCentre();
  const step = E.doc.page.w * 0.04;
  const taken = () => E.doc.objects.some((o) => {
    const c = centre(o);
    return Math.hypot(c[0] - x, c[1] - y) < step / 2;
  });
  let last = null;
  for (const a of list) {
    // fan new pictures out instead of stacking them exactly
    for (let n = 0; taken() && n < 12; n++) {
      x += step;
      y += step;
    }
    last = newObject(a, [x, y], E.doc.page);
    E.doc.objects.push(last);
  }
  if (last) E.sel = last.id;
  commit();
}

// Flips are across the page's axes, around the middle of what shows.
export function flip(axis) {
  const o = selected();
  if (!o) return;
  const before = centre(o);
  o.r = -o.r;
  if (axis === 'x') o.fx = !o.fx;
  else o.fy = !o.fy;
  const after = centre(o);
  o.x += before[0] - after[0];
  o.y += before[1] - after[1];
  commit();
}

export function order(where) {
  const o = selected();
  if (!o) return;
  const a = E.doc.objects;
  const i = a.indexOf(o);
  const j = { front: a.length - 1, back: 0, forward: Math.min(a.length - 1, i + 1), backward: Math.max(0, i - 1) }[where];
  if (i === j) return;
  a.splice(i, 1);
  a.splice(j, 0, o);
  commit();
}

// from and to are indexes in the stacking order (0 is the bottom)
export function moveLayer(from, to) {
  const a = E.doc.objects;
  if (from === to || from < 0 || to < 0 || from >= a.length || to >= a.length) return;
  const [o] = a.splice(from, 1);
  a.splice(to, 0, o);
  commit();
}

export function duplicate() {
  const o = selected();
  if (!o) return;
  const c = structuredClone(o);
  c.id = uid();
  c.x += E.doc.page.w * 0.03;
  c.y += E.doc.page.w * 0.03;
  E.doc.objects.splice(E.doc.objects.indexOf(o) + 1, 0, c);
  E.sel = c.id;
  commit();
}

export function remove() {
  const o = selected();
  if (!o) return;
  E.doc.objects = E.doc.objects.filter((q) => q !== o);
  for (const q of E.doc.objects) if (q.clip?.to === o.id) q.clip = null;
  E.sel = null;
  commit();
}

export function setHidden(id, hidden) {
  const o = byId(E.doc, id);
  if (!o) return;
  o.hidden = hidden;
  commit();
}

export function addCut(cut) {
  const o = selected();
  if (!o) return;
  o.cuts.push(cut);
  commit();
}

export function clearCuts() {
  const o = selected();
  if (!o || (!o.cuts.length && !o.matte)) return;
  o.cuts = [];
  o.matte = null;
  commit();
}

export function setMatte(assetId) {
  const o = selected();
  if (!o) return;
  o.matte = assetId;
  commit();
}

export function setClip(to, invert = false) {
  const o = selected();
  const target = byId(E.doc, to);
  if (!o || !target || to === o.id) return;
  o.clip = { to, invert };
  // as in Photoshop, the clipped picture sits right above its shape
  const a = E.doc.objects;
  if (a.indexOf(o) < a.indexOf(target)) {
    a.splice(a.indexOf(o), 1);
    a.splice(a.indexOf(target) + 1, 0, o);
  }
  commit();
}

export function releaseClip() {
  const o = selected();
  if (!o?.clip) return;
  o.clip = null;
  commit();
}

// The topmost visible object under a point, other than the selected one.
export function otherAt(page) {
  for (let i = E.doc.objects.length - 1; i >= 0; i--) {
    const o = E.doc.objects[i];
    if (o.id !== E.sel && !o.hidden && hits(o, ...page)) return o;
  }
  return null;
}

export function setPage(size) {
  const p = PAGES[size];
  if (!p) return;
  const dx = (p.w - E.doc.page.w) / 2;
  const dy = (p.h - E.doc.page.h) / 2;
  for (const o of E.doc.objects) {
    o.x += dx;
    o.y += dy;
  }
  Object.assign(E.doc.page, { size, w: p.w, h: p.h });
  commit();
  fit();
}

export function setBackground(id) {
  E.doc.page.bg = id;
  checker = null;
  commit();
}

function afterHistory() {
  if (E.sel && !byId(E.doc, E.sel)) E.sel = null;
  E.doc.updated = Date.now();
  on.change?.();
  on.select?.(selected());
  requestDraw();
}

export function undo() {
  if (history.undo(E.doc)) afterHistory();
}

export function redo() {
  if (history.redo(E.doc)) afterHistory();
}

export function nudge(dx, dy) {
  const o = selected();
  if (!o) return;
  o.x += dx / E.view.z;
  o.y += dy / E.view.z;
  commit();
}

export { history };

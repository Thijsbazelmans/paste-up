// The editing surface: view (pan and zoom), selection, touch and mouse gestures,
// and every change to the document. The UI around it lives in main.js.
//
// One finger: tap to select, drag an object to move it, drag empty board to pan.
// Two fingers: on the selected object, pinch and turn it; elsewhere, zoom the view.
// Corner handles scale, the knob above turns. A tool (cut, pick) takes over one finger.
import { whenReady } from './images.js';
import { drawObjects, paint, textureFor } from './render.js';
import { newText, layoutText, forgetText, whenFontsLoad } from './text.js';
import { clearEdges, newFrame } from './effects.js';
import { bgColor, corners, centre, topAt, byId, transformed, hits, newObject, PAGES } from './doc.js';
import * as history from './history.js';
import { uid } from './store.js';
import { theme, onTheme, deskCanvas, PX } from './theme.js';

export const E = { doc: null, view: { z: 1, x: 0, y: 0 }, sel: null, tool: null, W: 0, H: 0, dpr: 1 };
let board, stage, ctx, over, octx;
const edges = new Map(); // paper edges and shadows, by layer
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
  board.classList.toggle('rulers', guides.rulers);
  on = handlers;
  readColors();
  whenFontsLoad(() => {
    forgetText();
    requestDraw();
  });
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
  Object.assign(colors, { ink: t.ink, paper: t.paper, cut: t.cut, grid: t.grid });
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
  settleText();
  clearEdges(edges);
  forgetText();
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
  const R = guides.rulers ? RULER : 0; // the rulers take the top and left edge
  const { w, h } = E.doc.page;
  const z = Math.min((E.W - R - 2 * m) / w, (E.H - R - 2 * m) / h);
  E.view = { z, x: R + (E.W - R - w * z) / 2, y: R + (E.H - R - h * z) / 2 };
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
// While cutting, the whole picture has to show, also where it hangs off the page.
const pageOnly = () => guides.pageOnly && !E.tool;

// What lies over everything off the page: the desktop with holes in it, so that
// what hangs off shows faintly, or the bare desktop when only the page is in view.
let veil;
let veilOpaque = false;
function veilPattern() {
  if (!veil || veilOpaque !== pageOnly()) {
    veilOpaque = pageOnly();
    veil = ctx.createPattern(deskCanvas(Math.max(1, Math.round(PX * E.dpr)), !veilOpaque), 'repeat');
  }
  veil.setTransform(new DOMMatrix([1, 0, 0, 1, Math.round(E.view.x) * E.dpr, Math.round(E.view.y) * E.dpr]));
  return veil;
}

function draw() {
  queued = false;
  newFrame();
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
  const zoom = v.z * dpr; // canvas pixels to a page pixel
  if (o && E.tool?.ghost && !o.hidden) {
    const t = textureFor(o, o.s * zoom);
    if (t) {
      ctx.setTransform(...base);
      ctx.globalAlpha = 0.28;
      paint(ctx, { ...o, cuts: [] }, t);
      ctx.globalAlpha = 1;
    }
  }
  drawObjects(ctx, doc, base, (q) => textureFor(q, q.s * zoom, sliding !== null && q.id === E.sel), {
    px: zoom,
    cache: edges,
    // while a finger is down, edges are not worked out again; while cutting, they are left off
    live: pointers.size > 0,
    plain: E.tool?.ghost ? E.sel : null,
  });

  // whatever hangs off the page sinks into the desktop
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = veilPattern();
  ctx.beginPath();
  ctx.rect(0, 0, stage.width, stage.height);
  ctx.rect(sx, sy, sw, sh);
  ctx.fill('evenodd');

  // a frame, one old pixel wide
  const px = Math.max(1, Math.round(PX * dpr));
  ctx.fillStyle = colors.ink;
  ctx.beginPath();
  ctx.rect(sx - px, sy - px, sw + 2 * px, sh + 2 * px);
  ctx.rect(sx, sy, sw, sh);
  ctx.fill('evenodd');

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
  if (guides.grid) drawGrid(octx);
  drawSelection(octx);
  E.tool?.draw?.(octx);
  if (guides.rulers) drawRulers(octx);
}

// ---- rulers and grid, in inches: the page is 300 pixels to the inch ----

export const DPI = 300;
export const STEPS = [1, 1 / 2, 1 / 4, 1 / 8, 1 / 16, 1 / 32];
const RULER = 22;
export const guides = { rulers: false, grid: false, step: 1 / 4, pageOnly: false };
try {
  Object.assign(guides, JSON.parse(localStorage.getItem('paste-up-guides') || '{}'));
} catch {
  // nothing saved, or no storage
}

export function setGuides(patch) {
  const had = guides.rulers;
  Object.assign(guides, patch);
  try {
    localStorage.setItem('paste-up-guides', JSON.stringify(guides));
  } catch {
    // not remembered, then
  }
  board?.classList.toggle('rulers', guides.rulers);
  // make room for the rulers, or give it back, without the page jumping about
  if (had !== guides.rulers && E.doc) {
    const d = guides.rulers ? RULER / 2 : -RULER / 2;
    E.view.x += d;
    E.view.y += d;
    updateDesk();
  }
  requestDraw();
}

const isWhole = (n) => Math.abs(n - Math.round(n)) < 1e-6;

function drawGrid(c) {
  const { doc, view: v } = E;
  const inch = DPI * v.z;
  // too fine to see at this size: every other line, until it is
  let step = guides.step;
  while (step * inch < 6 && step < 1) step *= 2;
  const [x0, y0, w, h] = [v.x, v.y, doc.page.w * v.z, doc.page.h * v.z];
  const minor = new Path2D();
  const major = new Path2D();
  for (let i = 1; i * step * inch < w - 0.5; i++) {
    const x = Math.round(x0 + i * step * inch) + 0.5;
    const path = isWhole(i * step) ? major : minor;
    path.moveTo(x, y0);
    path.lineTo(x, y0 + h);
  }
  for (let i = 1; i * step * inch < h - 0.5; i++) {
    const y = Math.round(y0 + i * step * inch) + 0.5;
    const path = isWhole(i * step) ? major : minor;
    path.moveTo(x0, y);
    path.lineTo(x0 + w, y);
  }
  c.save();
  c.beginPath();
  c.rect(x0, y0, w, h);
  c.clip();
  c.lineWidth = 1;
  c.strokeStyle = colors.grid;
  c.setLineDash([1, 1]);
  c.stroke(minor);
  c.setLineDash([]);
  c.stroke(major);
  c.restore();
}

// Rulers along the top and left, like a layout program's: whole inches numbered,
// and halves, quarters, eighths, sixteenths and thirty-seconds as far as they fit.
// The selected picture's extent shows as a band.
const TICKS = [RULER - 8, 10, 7, 5, 4, 3];
function drawRulers(c) {
  const { view: v, W, H } = E;
  const R = RULER;
  const inch = DPI * v.z;
  let level = 0;
  while (level < 5 && inch / 2 ** (level + 1) >= 4) level++;
  const div = 2 ** level;
  const every = [1, 2, 5, 10, 20, 50].find((n) => inch * n >= 26) || 100;
  const o = selected();
  const span = o && !o.hidden ? corners(o).map(toScreen) : null;

  c.save();
  c.fillStyle = colors.paper;
  c.fillRect(0, 0, W, R);
  c.fillRect(0, 0, R, H);
  if (span) {
    const xs = span.map((p) => p[0]);
    const ys = span.map((p) => p[1]);
    c.fillStyle = shadeOf(c, colors.ink);
    c.fillRect(Math.max(R, Math.min(...xs)), 0, Math.max(...xs) - Math.max(R, Math.min(...xs)), R - PX);
    c.fillRect(0, Math.max(R, Math.min(...ys)), R - PX, Math.max(...ys) - Math.max(R, Math.min(...ys)));
  }
  c.fillStyle = colors.ink;
  c.fillRect(0, R - PX, W, PX);
  c.fillRect(R - PX, 0, PX, H);
  c.font = '12px "Pixelify Sans", Geneva, monospace';
  c.textBaseline = 'top';
  const tick = (k) => {
    let l = 0;
    for (let m = div; k % m !== 0; m /= 2) l++;
    return l;
  };
  for (let k = Math.floor(((R - v.x) / inch) * div); k <= Math.ceil(((W - v.x) / inch) * div); k++) {
    const x = Math.round(v.x + (k / div) * inch);
    if (x < R) continue;
    const l = tick(k);
    c.fillRect(x, R - PX - TICKS[l], l ? 1 : PX, TICKS[l]);
    if (!l && (k / div) % every === 0) label(c, String(k / div), x + 3, 2);
  }
  for (let k = Math.floor(((R - v.y) / inch) * div); k <= Math.ceil(((H - v.y) / inch) * div); k++) {
    const y = Math.round(v.y + (k / div) * inch);
    if (y < R) continue;
    const l = tick(k);
    c.fillRect(R - PX - TICKS[l], y, TICKS[l], l ? 1 : PX);
    if (!l && (k / div) % every === 0) label(c, String(k / div), 2, y + 3);
  }
  // the corner says what the numbers are
  c.fillStyle = colors.paper;
  c.fillRect(0, 0, R - PX, R - PX);
  c.fillStyle = colors.ink;
  c.fillText('in', 4, 5);
  c.restore();
}

// a number on a ruler, on a little patch of paper so it reads over the ticks
function label(c, text, x, y) {
  const w = c.measureText(text).width;
  c.fillStyle = colors.paper;
  c.fillRect(x - 1, y, w + 2, 12);
  c.fillStyle = colors.ink;
  c.fillText(text, x, y);
}

// A quarter of the pixels in a colour.
const shades = new Map();
function shadeOf(c, color) {
  if (!shades.has(color)) {
    const t = document.createElement('canvas');
    t.width = t.height = 2;
    const x = t.getContext('2d');
    x.fillStyle = color;
    x.fillRect(0, 0, 1, 1);
    const p = c.createPattern(t, 'repeat');
    p.setTransform(new DOMMatrix([PX, 0, 0, PX, 0, 0]));
    shades.set(color, p);
  }
  return shades.get(color);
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

// Little pixel pictures for handles: '#' ink, 'o' paper, '.' nothing.
export const KNOB = ['..####..', '.#oooo#.', '#oooooo#', '#oo##oo#', '#oo##oo#', '#oooooo#', '.#oooo#.', '..####..'];
export const GRIP = [
  '.###########.',
  '#ooooo#ooooo#',
  '#oooo###oooo#',
  '#ooo#####ooo#',
  '#ooooo#ooooo#',
  '#oo#oo#oo#oo#',
  '#o#########o#',
  '#oo#oo#oo#oo#',
  '#ooooo#ooooo#',
  '#ooo#####ooo#',
  '#oooo###oooo#',
  '#ooooo#ooooo#',
  '.###########.',
];

export function drawSprite(c, rows, x, y) {
  const x0 = Math.round(x - (rows[0].length * PX) / 2);
  const y0 = Math.round(y - (rows.length * PX) / 2);
  rows.forEach((row, j) => [...row].forEach((ch, i) => {
    if (ch === '.') return;
    c.fillStyle = ch === '#' ? colors.ink : colors.paper;
    c.fillRect(x0 + i * PX, y0 + j * PX, PX, PX);
  }));
}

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

// A chain on a tag, under each linked layer while one of them is selected.
const CHAIN = [
  '###############',
  '#ooooooooooooo#',
  '#oo###ooo###oo#',
  '#o#ooo#o#ooo#o#',
  '#o#oo#####oo#o#',
  '#o#ooo#o#ooo#o#',
  '#oo###ooo###oo#',
  '#ooooooooooooo#',
  '###############',
];
// A padlock on a tag, in place of the handles of a locked layer.
const PADLOCK = [
  '#############',
  '#ooooooooooo#',
  '#oooo###oooo#',
  '#ooo#ooo#ooo#',
  '#ooo#ooo#ooo#',
  '#oo#######oo#',
  '#oo###o###oo#',
  '#oo###o###oo#',
  '#oo#######oo#',
  '#ooooooooooo#',
  '#############',
];
function tag(c, q, rows) {
  const h = handles(q);
  const bottom = mid(h.cs[2], h.cs[3]);
  const dx = bottom[0] - h.ctr[0];
  const dy = bottom[1] - h.ctr[1];
  const len = Math.hypot(dx, dy) || 1;
  drawSprite(c, rows, bottom[0] + (dx / len) * 18, bottom[1] + (dy / len) * 18);
}

function drawSelection(c) {
  const o = selected();
  if (!o) return;
  const target = o.clip && byId(E.doc, o.clip.to);
  if (target) antLine(c, corners(target).map(toScreen), { dash: 2 });
  const linked = E.tool ? [] : linkedWith(o).filter((q) => !q.hidden);
  for (const q of linked) antLine(c, corners(q).map(toScreen), { dash: 8 });
  const h = handles(o);
  antLine(c, h.cs);
  if (E.tool) return;
  if (o.locked) {
    // on the edge of the outline, and always somewhere on screen
    const [x, y] = mid(h.cs[2], h.cs[3]);
    drawSprite(c, PADLOCK, Math.min(E.W - 24, Math.max(24, x)), Math.min(E.H - 24, Math.max(24, y)));
    return;
  }
  if (o.link) for (const q of [o, ...linked]) tag(c, q, CHAIN);
  antLine(c, [h.top, h.knob], { closed: false });
  for (const [x, y] of h.cs) pixelSquare(c, x, y, 10, true);
  drawSprite(c, KNOB, ...h.knob);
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

// Layers with the link on move, scale and turn as one; everything else stays per layer.
// A locked layer stays where it is, linked or not.
export const linkedWith = (o) => (o?.link && !o.locked && E.doc
  ? E.doc.objects.filter((q) => q.link && !q.locked && q !== o) : []);
const grab = (o) => [o, ...linkedWith(o)].map((q) => [q, snapshot(q)]);

// The same move for every layer in hand: scaled by k and turned by da around p0,
// which then lands on p1.
function apply(k, da, p0, p1) {
  for (const [q, q0] of g.moving) Object.assign(q, transformed(q0, k, da, p0, p1));
  changed = true;
}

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
  const free = o && !o.locked;
  const h = free && handleAt(o, p);
  if (h) {
    const pivot = centre(o);
    const ps = toScreen(pivot);
    Object.assign(g, { type: h, o0: snapshot(o), moving: grab(o), pivot, ps, d0: Math.max(1, dist(p, ps)), a0: angle(ps, p) });
    return;
  }
  // the selected object can be dragged wherever it shows, even under others
  const hit = free && hits(o, ...page) ? o : touchable(page);
  if (hit) {
    const again = hit.id === E.sel && performance.now() - lastTap.t < 400 && dist(p, lastTap.p) < 30;
    select(hit.id);
    lastTap = { t: again ? 0 : performance.now(), p };
    Object.assign(g, { type: 'move', o0: snapshot(hit), moving: grab(hit), again });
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
  if (onObject) Object.assign(g, { o0: snapshot(o), moving: grab(o) });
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
      apply(1, 0, [0, 0], [(p[0] - g.start[0]) / E.view.z, (p[1] - g.start[1]) / E.view.z]);
      break;
    case 'scale':
      if (!o) break;
      apply(Math.max(0.02, dist(p, g.ps) / g.d0), 0, g.pivot, g.pivot);
      break;
    case 'rotate':
      if (!o) break;
      apply(1, snapTurn(g.o0.r, angle(g.ps, p) - g.a0), g.pivot, g.pivot);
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
    apply(k, snapTurn(g.o0.r, angle(a, b) - g.a0), g.p0, toPage(c));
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
        if (g.type === 'pinch-object' && o) g = { type: 'move', start: rest, moved: true, o0: snapshot(o), moving: grab(o) };
        else if (E.tool) g = { type: 'idle', start: rest, moved: true };
        else g = { type: 'pan', start: rest, moved: true, v0: { ...E.view } };
      }
    } else if (pointers.size === 0) {
      if (g.type === 'tool' && e.type === 'pointerup') E.tool.up?.(toPage(p), p, g.moved);
      else if (g.type === 'tool') E.tool.cancel?.();
      else if (g.type === 'pan' && !g.moved && e.type === 'pointerup') tapEmpty(p);
      else if (g.type === 'move' && !g.moved && e.type === 'pointerup') tapLayer(p);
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

// The layer a touch at this point is for. With only the page in view, nothing
// off the page can be touched.
function touchable(page) {
  const { w, h } = E.doc.page;
  if (pageOnly() && (page[0] < 0 || page[1] < 0 || page[0] > w || page[1] > h)) return null;
  return topAt(E.doc, ...page);
}

// Dragging moves the selected layer even where others cover it, but a tap picks
// what is on top there, so a big picture doesn't keep the selection to itself.
function tapLayer(p) {
  const top = touchable(toPage(p));
  if (top?.id !== E.sel) select(top?.id || null);
  else if (g.again) on.doubleTap?.(selected());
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

// Flips are across the page's axes, around the middle of what shows. Linked layers
// flip as one piece, around the middle of them all.
export function flip(axis) {
  const o = selected();
  if (!o) return;
  const all = [o, ...linkedWith(o)];
  const seen = all.filter((q) => !q.hidden);
  const at = (seen.length ? seen : all).flatMap(corners).map((c) => c[axis === 'x' ? 0 : 1]);
  const middle = (Math.min(...at) + Math.max(...at)) / 2;
  const key = axis === 'x' ? 'fx' : 'fy';
  for (const q of all) {
    q[axis] = 2 * middle - q[axis];
    q.r = -q.r;
    q[key] = !q[key];
  }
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
  delete c.link;
  delete c.locked;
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

export function setPage(size, own = null) {
  const p = size === 'custom' ? own : PAGES[size];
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
  settleText();
  if (history.undo(E.doc)) afterHistory();
}

export function redo() {
  settleText();
  if (history.redo(E.doc)) afterHistory();
}

// ---- text and looks ----

export function addText() {
  const o = newText(viewCentre(), E.doc.page);
  o.id = uid();
  E.doc.objects.push(o);
  E.sel = o.id;
  commit();
  return o;
}

// Typing changes the text at once; it goes into the history a moment after the last key.
let textTimer = null;
// `live`: under a moving finger; nothing goes into the history until a call without it.
export function setText(patch, { typing = false, live = false } = {}) {
  const o = selected();
  if (o?.type !== 'text') return;
  Object.assign(o, patch);
  layoutText(o);
  if (!typing && !live) {
    settleText();
    commit();
    return;
  }
  requestDraw();
  if (live) return;
  clearTimeout(textTimer);
  textTimer = setTimeout(settleText, 700);
}

export function settleText() {
  if (textTimer === null) return;
  clearTimeout(textTimer);
  textTimer = null;
  commit();
}

// A text layer becomes a picture layer: same place, size, cuts, look and links.
export function toPicture(id, asset) {
  const o = byId(E.doc, id);
  if (o?.type !== 'text') return;
  o.s *= o.w / asset.w;
  Object.assign(o, { asset: asset.id, w: asset.w, h: asset.h, boxed: true });
  for (const k of ['type', 'text', 'font', 'bold', 'ink', 'strip', 'align']) delete o[k];
  commit();
}

// Tone, sliders, blend, edge and shadow. null is the plain choice, and is left out.
// While a slider moves (live), the page follows, a little coarser until it rests;
// it goes into the history on release.
let sliding = null;
export function setLook(patch, { live = false } = {}) {
  const o = selected();
  if (!o) return;
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined || v === '') delete o[k];
    else o[k] = v;
  }
  clearTimeout(sliding);
  sliding = null;
  if (!live) {
    commit();
    return;
  }
  sliding = setTimeout(() => {
    sliding = null;
    requestDraw();
  }, 250);
  requestDraw();
}

export function nudge(dx, dy) {
  const o = selected();
  if (!o || o.locked) return;
  for (const q of [o, ...linkedWith(o)]) {
    q.x += dx / E.view.z;
    q.y += dy / E.view.z;
  }
  commit();
}

export function setLink(id, on) {
  const o = byId(E.doc, id);
  if (!o) return;
  if (on) o.link = true;
  else delete o.link;
  commit();
}

// A locked layer lets touches through to what is under it, and stays where it is.
export function setLocked(id, on) {
  const o = byId(E.doc, id);
  if (!o) return;
  if (on) o.locked = true;
  else delete o.locked;
  commit();
}

// The All buttons in Layers: lock, link or show every layer, or the reverse.
export function lockAll(on) {
  for (const o of E.doc.objects) {
    if (on) o.locked = true;
    else delete o.locked;
  }
  commit();
}

export function linkAll(on) {
  for (const o of E.doc.objects) {
    if (on) o.link = true;
    else delete o.link;
  }
  commit();
}

export function showAll(on) {
  for (const o of E.doc.objects) o.hidden = !on;
  commit();
}

export { history };

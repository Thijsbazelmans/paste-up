// Text layers. A text object is laid out at 100 units to the em; its w and h are
// that layout's size, and s scales it onto the page like any picture. The drawing
// is made at the size it is shown, so it stays sharp when zoomed or saved.
import { canvas, release } from './images.js';

export const EM = 100;
const LINE = 1.15;
const DROP = 0.04 * EM; // letters sit a little under the middle of their line

// Most faces come with iPhones and Macs and cost nothing; elsewhere the next one in the
// list stands in. The ones with a `file` are in fonts/more and are fetched when picked.
// `one`: there is only one weight. `first`: from before there was a choice, so always
// offered, also where a stand-in has to do.
export const FONTS = {
  grotesk: { label: 'Helvetica Neue', group: 'Plain', first: true, family: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
  futura: { label: 'Futura', group: 'Plain', first: true, family: 'Futura, "Century Gothic", "Trebuchet MS", sans-serif' },
  gill: { label: 'Gill Sans', group: 'Plain', family: '"Gill Sans", "Trebuchet MS", sans-serif' },
  din: { label: 'DIN Condensed', group: 'Posters', one: true, family: '"DIN Condensed", Impact, sans-serif' },
  impact: { label: 'Impact', group: 'Posters', one: true, family: 'Impact, "Arial Black", sans-serif' },
  sixcaps: { label: 'Six Caps', group: 'Posters', one: true, file: 'SixCaps', family: '"Six Caps", "DIN Condensed", Impact, sans-serif' },
  rubikmono: { label: 'Rubik Mono One', group: 'Posters', one: true, file: 'RubikMonoOne-Regular', family: '"Rubik Mono One", Impact, sans-serif' },
  alfaslab: { label: 'Alfa Slab One', group: 'Posters', one: true, file: 'AlfaSlabOne-Regular', family: '"Alfa Slab One", Rockwell, serif' },
  abril: { label: 'Abril Fatface', group: 'Posters', one: true, file: 'AbrilFatface-Regular', family: '"Abril Fatface", Didot, serif' },
  shrikhand: { label: 'Shrikhand', group: 'Posters', one: true, file: 'Shrikhand-Regular', family: 'Shrikhand, Cooper, serif' },
  serif: { label: 'Baskerville', group: 'Books', first: true, family: 'Baskerville, "Baskerville Old Face", Georgia, "Times New Roman", serif' },
  cochin: { label: 'Cochin', group: 'Books', family: 'Cochin, Georgia, serif' },
  didone: { label: 'Didot', group: 'Books', first: true, family: 'Didot, "Bodoni 72", "Bodoni MT", Georgia, serif' },
  bodoni: { label: 'Bodoni 72', group: 'Books', family: '"Bodoni 72", "Bodoni MT", Didot, serif' },
  rockwell: { label: 'Rockwell', group: 'Books', family: 'Rockwell, Georgia, serif' },
  typewriter: { label: 'American Typewriter', group: 'Typed', first: true, family: '"American Typewriter", "Courier New", Courier, monospace' },
  courier: { label: 'Courier New', group: 'Typed', family: '"Courier New", Courier, monospace' },
  elite: { label: 'Special Elite', group: 'Typed', one: true, file: 'SpecialElite-Regular', family: '"Special Elite", "American Typewriter", monospace' },
  vt323: { label: 'VT323', group: 'Typed', one: true, file: 'VT323-Regular', family: 'VT323, "Courier New", monospace' },
  pixel: { label: 'Pixelify Sans', group: 'Typed', first: true, family: '"Pixelify Sans", monospace' },
  copperplate: { label: 'Copperplate', group: 'Signs', family: 'Copperplate, Georgia, serif' },
  rye: { label: 'Rye', group: 'Signs', one: true, file: 'Rye-Regular', family: 'Rye, Rockwell, serif' },
  stencil: { label: 'Stardos Stencil', group: 'Signs', one: true, file: 'StardosStencil-Bold', family: '"Stardos Stencil", Rockwell, serif' },
  bangers: { label: 'Bangers', group: 'Signs', one: true, file: 'Bangers-Regular', family: 'Bangers, Impact, sans-serif' },
  monoton: { label: 'Monoton', group: 'Signs', one: true, file: 'Monoton-Regular', family: 'Monoton, Futura, sans-serif' },
  fraktur: { label: 'UnifrakturCook', group: 'Signs', one: true, file: 'UnifrakturCook-Bold', family: 'UnifrakturCook, Didot, serif' },
  snell: { label: 'Snell Roundhand', group: 'By hand', family: '"Snell Roundhand", cursive' },
  zapfino: { label: 'Zapfino', group: 'By hand', one: true, family: 'Zapfino, "Snell Roundhand", cursive' },
  marker: { label: 'Marker Felt', group: 'By hand', family: '"Marker Felt", "Comic Sans MS", cursive' },
  chalk: { label: 'Chalkduster', group: 'By hand', one: true, family: 'Chalkduster, "Marker Felt", cursive' },
};
const faceOf = (id) => FONTS[id] || FONTS.grotesk;

// Fetched faces: 'loading', 'ready', or 'missing' (no connection), when the stand-in shows.
const faces = new Map();
let fontIn = () => {};

// Resolves to whether the face can be used. One that was missing is tried again.
export function loadFont(id) {
  const f = faceOf(id);
  if (!f.file) return Promise.resolve(true);
  const had = faces.get(id);
  if (had && had.state !== 'missing') return had.done;
  const entry = { state: 'loading' };
  entry.done = (async () => {
    try {
      const url = new URL(`fonts/more/${f.file}.woff2`, document.baseURI);
      const face = new FontFace(f.family.split(',')[0].replaceAll('"', ''), `url("${url}") format("woff2")`);
      await face.load();
      document.fonts.add(face);
      entry.state = 'ready';
    } catch (err) {
      console.warn(`${f.label} did not load:`, err);
      entry.state = 'missing';
    }
    fontIn();
    return entry.state === 'ready';
  })();
  faces.set(id, entry);
  return entry.done;
}

// Is this face still on its way? Asking for it sets it off.
function waiting(id) {
  if (!faceOf(id).file) return false;
  if (!faces.has(id)) loadFont(id);
  return faces.get(id).state === 'loading';
}

// Does this device have the face, or can it be fetched? A face that is not there comes
// out exactly as wide as whatever stands in for it.
const found = new Map();
export function onOffer(id) {
  const f = faceOf(id);
  if (f.first || f.file) return true;
  if (!found.has(id)) {
    const x = canvas(8, 8).getContext('2d');
    const width = (family) => {
      x.font = `72px ${family}`;
      return x.measureText('Hamburgefonstiv 128').width;
    };
    const name = f.family.split(',')[0];
    found.set(id, ['monospace', 'serif'].some((base) => width(`${name}, ${base}`) !== width(base)));
  }
  return found.get(id);
}

// The inks at hand. Any other is stored as the colour itself, '#rrggbb'.
export const INKS = [
  { id: 'black', label: 'Black', color: '#141414' },
  { id: 'white', label: 'White', color: '#ffffff' },
  { id: 'red', label: 'Red', color: '#d32239' },
  { id: 'blue', label: 'Blue', color: '#1f4fd1' },
  { id: 'yellow', label: 'Yellow', color: '#f6d30b' },
];

// A strip of paper behind each line, like a label cut from a magazine.
export const STRIPS = [
  { id: 'none', label: 'None', color: null },
  // the same paper as a paper edge, so a strip with an edge is one piece
  { id: 'white', label: 'White', color: '#fbfaf5' },
  { id: 'black', label: 'Black', color: '#141414' },
  { id: 'yellow', label: 'Yellow', color: '#f6d30b' },
];

export const inkColor = (id) => (id?.[0] === '#' ? id : (INKS.find((i) => i.id === id) || INKS[0]).color);
const strip = (id) => STRIPS.find((i) => i.id === id)?.color || null;
const font = (o, size) => `${o.bold && !faceOf(o.font).one ? 700 : 400} ${size}px ${faceOf(o.font).family}`;

let measurer;
function measure(o) {
  if (!measurer) measurer = canvas(8, 8).getContext('2d');
  measurer.font = font(o, EM);
  measurer.textBaseline = 'middle';
  const lines = String(o.text || ' ').split('\n').map((t) => t || ' ');
  const pad = strip(o.strip) ? { x: 0.28 * EM, y: 0.08 * EM } : { x: 0.06 * EM, y: 0.04 * EM };
  const ink = lines.map((t) => measurer.measureText(t));
  const widths = ink.map((m) => m.width);
  // swashes and tall letters reach outside their line: make room for them
  const half = (LINE * EM) / 2;
  pad.x = Math.max(pad.x, ...ink.flatMap((m) => [m.actualBoundingBoxLeft + 2, m.actualBoundingBoxRight - m.width + 2]));
  pad.y = Math.max(pad.y, ink[0].actualBoundingBoxAscent - half - DROP + 2, ink.at(-1).actualBoundingBoxDescent + DROP - half + 2);
  const w = Math.ceil(Math.max(...widths) + 2 * pad.x);
  const h = Math.ceil(lines.length * LINE * EM + 2 * pad.y);
  return { lines, widths, pad, w, h };
}

// The size of the text at 100 units to the em; call after any change to it.
export function layoutText(o) {
  const m = measure(o);
  o.w = m.w;
  o.h = m.h;
  o.name = String(o.text || '').split('\n')[0].trim().slice(0, 32) || 'Text';
  return o;
}

// For pages from before that room was made: a bigger box where one is needed, with the
// letters and the cuts where they were.
export function refitText(o) {
  const { w, h } = o;
  layoutText(o);
  if (o.w === w && o.h === h) return;
  const fit = (pts) => pts.map((v, i) => 0.5 + (v - 0.5) * (i % 2 ? h / o.h : w / o.w));
  for (const c of o.cuts) {
    c.pts = fit(c.pts);
    if (c.frame) c.frame = fit(c.frame);
  }
}

export function newText(at, page) {
  const o = {
    id: null, type: 'text', text: 'Text', font: 'grotesk', bold: true, ink: 'black', strip: 'none', align: 'center',
    asset: null, name: 'Text', w: 0, h: 0, x: at[0], y: at[1], s: 1, r: 0, fx: false, fy: false,
    hidden: false, cuts: [], matte: null, clip: null,
  };
  layoutText(o);
  // about a quarter of the page wide to start with
  o.s = (page.w * 0.28) / o.w;
  return o;
}

// The text drawn at k pixels to the unit.
export function drawText(o, k) {
  const m = measure(o);
  const c = canvas(Math.max(1, m.w * k), Math.max(1, m.h * k));
  const x = c.getContext('2d');
  x.scale(c.width / m.w, c.height / m.h);
  x.font = font(o, EM);
  x.textBaseline = 'middle';
  const back = strip(o.strip);
  m.lines.forEach((t, i) => {
    const tw = m.widths[i];
    const left = o.align === 'left' ? m.pad.x : o.align === 'right' ? m.w - m.pad.x - tw : (m.w - tw) / 2;
    const top = m.pad.y + i * LINE * EM;
    if (back && t.trim()) {
      x.fillStyle = back;
      x.fillRect(left - m.pad.x * 0.8, top + 0.04 * EM, tw + m.pad.x * 1.6, LINE * EM - 0.08 * EM);
    }
    x.fillStyle = inkColor(o.ink);
    x.fillText(t, left, top + (LINE * EM) / 2 + DROP);
  });
  return c;
}

// The text as a picture of its own: twice as fine as it is on the page, so that it
// can still grow, within what a phone can hold.
export function rasterText(o) {
  const long = Math.max(o.w, o.h);
  return drawText(o, Math.min(Math.max(o.s * 2, 1600 / long), 4096 / long));
}

// On screen: drawn again only when the text or its size on screen changes much.
const shown = new Map();
const keyOf = (o) => [o.text, o.font, o.bold, o.ink, o.strip, o.align].join('|');
export function textTexture(o, need = 1) {
  if (waiting(o.font)) return null;
  // in steps of √2, so zooming does not draw it again at every frame
  const k = Math.min(16, Math.max(0.05, 2 ** (Math.ceil(Math.log2(need) * 2) / 2)));
  const limit = 4096 / Math.max(o.w, o.h);
  const kk = Math.min(k, limit);
  const key = `${keyOf(o)}|${kk}`;
  const had = shown.get(o.id);
  if (had?.key === key) return had.canvas;
  if (had) release(had.canvas);
  const c = drawText(o, kk);
  shown.set(o.id, { key, canvas: c });
  return c;
}

export function forgetText() {
  for (const { canvas: c } of shown.values()) release(c);
  shown.clear();
}

// Once a face is in (or turns out to be missing), the text has to be drawn again.
export function whenFontsLoad(fn) {
  fontIn = fn;
  document.fonts?.addEventListener?.('loadingdone', fn);
}

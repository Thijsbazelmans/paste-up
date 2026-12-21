// Text layers. A text object is laid out at 100 units to the em; its w and h are
// that layout's size, and s scales it onto the page like any picture. The drawing
// is made at the size it is shown, so it stays sharp when zoomed or saved.
import { canvas, release } from './images.js';

export const EM = 100;
const LINE = 1.15;

// Faces found on iPhones and Macs; elsewhere the next one in the list stands in.
export const FONTS = {
  grotesk: { label: 'Grotesk', family: '"Helvetica Neue", Helvetica, Arial, sans-serif' },
  serif: { label: 'Serif', family: 'Baskerville, "Baskerville Old Face", Georgia, "Times New Roman", serif' },
  didone: { label: 'Didone', family: 'Didot, "Bodoni 72", "Bodoni MT", Georgia, serif' },
  typewriter: { label: 'Typewriter', family: '"American Typewriter", "Courier New", Courier, monospace' },
  futura: { label: 'Futura', family: 'Futura, "Century Gothic", "Trebuchet MS", sans-serif' },
  pixel: { label: 'Pixel', family: '"Pixelify Sans", monospace' },
};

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

const ink = (id) => (INKS.find((i) => i.id === id) || INKS[0]).color;
const strip = (id) => STRIPS.find((i) => i.id === id)?.color || null;
const font = (o, size) => `${o.bold ? 700 : 400} ${size}px ${(FONTS[o.font] || FONTS.grotesk).family}`;

let measurer;
function measure(o) {
  if (!measurer) measurer = canvas(8, 8).getContext('2d');
  measurer.font = font(o, EM);
  const lines = String(o.text || ' ').split('\n').map((t) => t || ' ');
  const pad = strip(o.strip) ? { x: 0.28 * EM, y: 0.08 * EM } : { x: 0.06 * EM, y: 0.04 * EM };
  const widths = lines.map((t) => measurer.measureText(t).width);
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
    x.fillStyle = ink(o.ink);
    x.fillText(t, left, top + (LINE * EM) / 2 + 0.04 * EM);
  });
  return c;
}

// On screen: drawn again only when the text or its size on screen changes much.
const shown = new Map();
const keyOf = (o) => [o.text, o.font, o.bold, o.ink, o.strip, o.align].join('|');
export function textTexture(o, need = 1) {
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

// A face that was still loading draws as a stand-in: draw again once it is in.
export function whenFontsLoad(fn) {
  document.fonts?.addEventListener?.('loadingdone', fn);
}

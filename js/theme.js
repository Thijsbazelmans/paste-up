// Colour schemes, and the pixel parts that depend on them: desktop patterns and
// button frames. Everything is drawn on a grid of 2 CSS px per screen pixel,
// like an old Mac at double size.
export const PX = 2;

const pastels = { mint: '#93f0d6', yellow: '#fbf08b', salmon: '#f8887c', lavender: '#ab9ef3', sky: '#b6ecf8', pink: '#f6b4de', peach: '#ffcf9a' };

export const THEMES = {
  lagoon: {
    label: 'Lagoon',
    ink: '#000000', paper: '#ffffff', grey: '#7a7a7a',
    desk: '#2aa3c0', deskInk: '#13586b', pattern: 'scales',
    face: '#ffffff', menu: '#ffffff', balloon: pastels.yellow, cut: '#d4202f', highlight: '#000000', grid: '#1b93b3',
    tint: { cut: pastels.salmon, clip: pastels.lavender, pick: pastels.lavender, layers: pastels.sky, page: pastels.mint, order: pastels.yellow, export: pastels.mint, dialog: pastels.sky, look: pastels.pink, text: pastels.peach, finder: '#ffffff' },
  },
  classic: {
    label: '1-bit',
    ink: '#000000', paper: '#ffffff', grey: '#000000',
    desk: '#ffffff', deskInk: '#000000', pattern: 'grey',
    face: '#ffffff', menu: '#ffffff', balloon: '#ffffff', cut: '#000000', highlight: '#000000', grid: '#000000',
    tint: {},
  },
  platinum: {
    label: 'Platinum',
    ink: '#000000', paper: '#ffffff', grey: '#808080',
    desk: '#8e8ec2', deskInk: '#7b7bb0', pattern: 'weave',
    face: '#dddddd', menu: '#eeeeee', balloon: '#ffffcc', cut: '#c8102e', highlight: '#3c3cb4', grid: '#5a5ad0',
    bevel: { light: '#ffffff', dark: '#999999' },
    tint: { finder: '#ffffff' },
  },
  night: {
    label: 'Night',
    ink: '#f2f2f2', paper: '#000000', grey: '#8a8a8a',
    desk: '#000000', deskInk: '#2c2c2c', pattern: 'dots',
    face: '#000000', menu: '#000000', balloon: '#000000', cut: '#ff5a6e', highlight: '#f2f2f2', grid: '#8a8a8a',
    tint: {},
  },
};

// 8 × 8 desktop patterns, '#' in the pattern colour
const PATTERNS = {
  scales: ['..####..', '.#....#.', '#......#', '#......#', '##....##', '..#..#..', '...##...', '...##...'],
  grey: ['#.#.#.#.', '.#.#.#.#', '#.#.#.#.', '.#.#.#.#', '#.#.#.#.', '.#.#.#.#', '#.#.#.#.', '.#.#.#.#'],
  weave: ['#.......', '.#......', '..#.....', '........', '....#...', '.....#..', '......#.', '........'],
  dots: ['#.......', '........', '........', '........', '....#...', '........', '........', '........'],
};

// The desktop pattern at `cell` device pixels per pattern pixel; with `dither`,
// only every other pixel (the rest transparent).
export function deskCanvas(cell, dither = false) {
  const t = current;
  const c = document.createElement('canvas');
  c.width = c.height = 8 * cell;
  const x = c.getContext('2d');
  PATTERNS[t.pattern].forEach((row, y) => [...row].forEach((ch, i) => {
    if (dither && (i + y) % 2) return;
    x.fillStyle = ch === '#' ? t.deskInk : t.desk;
    x.fillRect(i * cell, y * cell, cell, cell);
  }));
  return c;
}

function patternUrl(t) {
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const x = c.getContext('2d');
  x.fillStyle = t.desk;
  x.fillRect(0, 0, 8, 8);
  x.fillStyle = t.deskInk;
  PATTERNS[t.pattern].forEach((row, y) => [...row].forEach((ch, i) => ch === '#' && x.fillRect(i, y, 1, 1)));
  return `url("${c.toDataURL()}")`;
}

// A rectangle with stepped corners; d[i] is how far row i (from the top) is pulled in.
function stepped(x, y, w, h, d) {
  const k = d.length;
  const D = (i) => (i < k ? d[i] : 0);
  let p = `M${x + D(0)} ${y}H${x + w - D(0)}`;
  for (let i = 0; i < k; i++) p += `V${y + i + 1}H${x + w - D(i + 1)}`;
  p += `V${y + h - k}`;
  for (let i = k - 1; i >= 0; i--) p += `H${x + w - D(i)}V${y + h - i}`;
  p += `H${x + D(0)}`;
  for (let i = 0; i < k; i++) p += `V${y + h - i - 1}H${x + D(i + 1)}`;
  p += `V${y + k}`;
  for (let i = k - 1; i >= 0; i--) p += `H${x + D(i)}V${y + i}`;
  return `${p}Z`;
}

const svgUrl = (w, h, body) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">${body}</svg>`)}")`;

// A pixel button for border-image: 12 × 12, slices of 4.
function buttonUrl(border, face, bevel) {
  let body = `<path fill="${border}" d="${stepped(0, 0, 12, 12, [2, 1])}"/><path fill="${face}" d="${stepped(1, 1, 10, 10, [1])}"/>`;
  if (bevel) body += `<path fill="${bevel.light}" d="M2 2h8v1H3v7H2z"/><path fill="${bevel.dark}" d="M10 3h1v7h-1zM3 10h8v1H3z"/>`;
  return svgUrl(12, 12, body);
}

// The default button: a thick ring, a gap, then the button. 18 × 18, slices of 8.
function defaultUrl(border, face, bevel) {
  let body = `<path fill="${border}" fill-rule="evenodd" d="${stepped(0, 0, 18, 18, [3, 2, 1, 1])}${stepped(3, 3, 12, 12, [1])}"/>`;
  body += `<path fill="${border}" d="${stepped(4, 4, 10, 10, [2, 1])}"/><path fill="${face}" d="${stepped(5, 5, 8, 8, [1])}"/>`;
  if (bevel) body += `<path fill="${bevel.light}" d="M6 6h6v1H7v5H6z"/><path fill="${bevel.dark}" d="M12 7h1v5h-1zM7 12h6v1H7z"/>`;
  return svgUrl(18, 18, body);
}

// A balloon: rounded, 12 × 12, slices of 4.
function balloonUrl(border, face) {
  return svgUrl(12, 12, `<path fill="${border}" d="${stepped(0, 0, 12, 12, [3, 1, 1])}"/><path fill="${face}" d="${stepped(1, 1, 10, 10, [2, 1])}"/>`);
}

// The balloon's tail, 10 × 9, pointing down and to the left.
function tailUrl(border, face) {
  let body = '';
  for (let y = 0; y < 9; y++) {
    const w = 10 - y; // ink at both ends of the row, face between
    body += `<rect x="0" y="${y}" width="1" height="1" fill="${border}"/>`;
    if (y < 8) {
      if (w - 2 > 0) body += `<rect x="1" y="${y}" width="${w - 2}" height="1" fill="${face}"/>`;
      body += `<rect x="${w - 1}" y="${y}" width="1" height="1" fill="${border}"/>`;
    } else body += `<rect x="1" y="${y}" width="1" height="1" fill="${border}"/>`;
  }
  return svgUrl(10, 9, body);
}

let current = null;
const listeners = new Set();
export const onTheme = (fn) => listeners.add(fn);
export const theme = () => current;

export function applyTheme(name) {
  const key = THEMES[name] ? name : 'lagoon';
  const t = THEMES[key];
  current = { key, ...t };
  const r = document.documentElement;
  r.dataset.theme = key;
  const set = (k, v) => r.style.setProperty(`--${k}`, v);
  set('ink', t.ink);
  set('paper', t.paper);
  set('grey', t.grey);
  set('face', t.face);
  set('menu', t.menu);
  set('desk', t.desk);
  set('desk-ink', t.deskInk);
  set('balloon', t.balloon);
  set('cut', t.cut);
  set('highlight', t.highlight);
  for (const k of ['cut', 'clip', 'pick', 'layers', 'page', 'order', 'export', 'dialog', 'look', 'text', 'finder']) set(`tint-${k}`, t.tint[k] || t.face);
  set('pattern', patternUrl(t));
  set('btn', buttonUrl(t.ink, t.bevel ? t.face : t.paper, t.bevel));
  set('btn-on', buttonUrl(t.ink, t.ink));
  set('btn-off', buttonUrl(t.grey, t.bevel ? t.face : t.paper, t.bevel));
  set('btn-default', defaultUrl(t.ink, t.bevel ? t.face : t.paper, t.bevel));
  set('btn-default-on', defaultUrl(t.ink, t.ink));
  set('balloon-frame', balloonUrl(t.ink, t.balloon));
  set('balloon-tail', tailUrl(t.ink, t.balloon));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.menu);
  try {
    localStorage.setItem('paste-up-theme', key);
  } catch {
    // private browsing: the choice just isn't remembered
  }
  for (const fn of listeners) fn(current);
}

export function startTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem('paste-up-theme');
  } catch {
    // ignore
  }
  applyTheme(saved || (matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'lagoon'));
}

// The ink colours: 256 of them, as on an old 8-bit screen. 16 hues in 3 strengths and
// 5 brightnesses make 240, and 16 greys (black and white among them) the rest. The
// wheel shows one brightness at a time, with that brightness's grey as its middle.

// More steps where the eye sees more of them: many warm hues, few greens.
const HUES = [0, 14, 28, 43, 58, 75, 105, 145, 170, 190, 207, 225, 250, 275, 300, 335];
const STRENGTHS = [0, 0.4, 0.7, 1]; // ring 0 is the middle
const LEVELS = [1, 0.8, 0.6, 0.4, 0.2];
const HUB = 0.24; // of the radius

export const BRIGHTNESSES = LEVELS.length;

const hex = (rgb) => `#${rgb.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
const channels = (color) => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));

export function colorAt({ hue, ring, level }) {
  const s = STRENGTHS[ring];
  const v = LEVELS[level];
  const part = (n) => {
    const k = (n + HUES[hue] / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return hex([part(5), part(3), part(1)]);
}

export const GREYS = Array.from({ length: 16 }, (_, i) => hex([i / 15, i / 15, i / 15]));

// Where a colour is on the wheel, or the nearest place to it. A grey or a black is the
// middle at the brightness given: it must not turn the whole wheel dark.
export function placeOf(color, level = 0) {
  const want = channels(color);
  if (Math.max(...want) - Math.min(...want) < 8) return { hue: 0, ring: 0, level };
  let best = null;
  let least = Infinity;
  for (let l = 0; l < LEVELS.length; l++) {
    for (let ring = 1; ring < STRENGTHS.length; ring++) {
      for (let hue = 0; hue < HUES.length; hue++) {
        const at = { hue, ring, level: l };
        const far = channels(colorAt(at)).reduce((sum, v, i) => sum + (v - want[i]) ** 2, 0);
        if (far < least) [best, least] = [at, far];
      }
    }
  }
  return best;
}

// The hue and ring at a point, measured from the middle in radii. Past the rim counts
// as the outer ring, so a finger may run over the edge.
export function cellAt(x, y) {
  const r = Math.hypot(x, y);
  if (r < HUB) return { hue: 0, ring: 0 };
  const turn = (Math.atan2(x, -y) / (Math.PI * 2) + 1 + 0.5 / HUES.length) % 1;
  const ring = 1 + Math.floor(((r - HUB) / (1 - HUB)) * (STRENGTHS.length - 1));
  return { hue: Math.floor(turn * HUES.length), ring: Math.min(STRENGTHS.length - 1, ring) };
}

// Draws the wheel in square pixels, `size` across. The place that has the colour `on`
// gets an outline; `hub` is another colour for the middle.
export function drawWheel(canvas, size, { level = 0, on = null, rim = '#000', hub = null } = {}) {
  canvas.width = size;
  canvas.height = size;
  const c = canvas.getContext('2d');
  const mid = size / 2;
  const inner = mid - 1; // the rim is one pixel
  const cell = (i, j) => {
    const [x, y] = [i + 0.5 - mid, j + 0.5 - mid];
    const r = Math.hypot(x, y);
    if (r > mid) return null;
    if (r > inner) return rim;
    const at = { ...cellAt(x / inner, y / inner), level };
    return at.ring === 0 && hub ? hub : colorAt(at);
  };
  const grid = Array.from({ length: size }, (_, j) => Array.from({ length: size }, (_, i) => cell(i, j)));
  const mark = on && (channels(on)[0] * 0.3 + channels(on)[1] * 0.59 + channels(on)[2] * 0.11 > 110 ? '#000000' : '#ffffff');
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const color = grid[j][i];
      if (!color) continue;
      const edge = color === on && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => grid[j + b]?.[i + a] !== on);
      c.fillStyle = edge ? mark : color;
      c.fillRect(i, j, 1, 1);
    }
  }
}

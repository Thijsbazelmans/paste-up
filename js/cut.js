// Tools that take over one finger on the board: cutting shapes, and picking the
// object to clip to. Shapes are drawn in page space so zooming mid-shape is fine.
import { toScreen, toPage, selected, addCut, otherAt, colors, requestDraw } from './editor.js';
import { pageToUv } from './doc.js';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const round = (n) => Math.round(n * 10000) / 10000;

// Ramer–Douglas–Peucker, on screen points
function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  let worst = 0;
  let at = 0;
  const len = dist(a, b);
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    // a loop ends where it starts: then measure from that point instead of a line
    const d = len < 1 ? dist(p, a) : Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / len;
    if (d > worst) {
      worst = d;
      at = i;
    }
  }
  if (worst <= eps) return [a, b];
  return [...simplify(pts.slice(0, at + 1), eps).slice(0, -1), ...simplify(pts.slice(at), eps)];
}

function boxShape(shape, a, b) {
  const [x0, y0] = [Math.min(a[0], b[0]), Math.min(a[1], b[1])];
  const [x1, y1] = [Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  if (shape === 'rect') return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const [cx, cy, rx, ry] = [(x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2];
  return Array.from({ length: 72 }, (_, i) => {
    const t = (i / 72) * Math.PI * 2;
    return [cx + rx * Math.cos(t), cy + ry * Math.sin(t)];
  });
}

export const SHAPES = {
  subject: { label: 'Subject', hint: { keep: 'Tap what you want to keep, or draw loosely around it.', remove: 'Tap what you want to cut away, or draw loosely around it.' } },
  free: { label: 'Freehand', hint: { keep: 'Draw around what you want to keep.', remove: 'Draw around what you want to cut away.' } },
  rect: { label: 'Rectangle', hint: { keep: 'Drag across what you want to keep.', remove: 'Drag across what you want to cut away.' } },
  ellipse: { label: 'Ellipse', hint: { keep: 'Drag across what you want to keep.', remove: 'Drag across what you want to cut away.' } },
  poly: { label: 'Polygon', hint: { keep: 'Tap the corners. Tap the first one again to close.', remove: 'Tap the corners. Tap the first one again to close.' } },
};

export function cutTool({ shape = 'free', mode = 'keep', onPoints = () => {}, onSubject = () => {} } = {}) {
  let pts = []; // page points
  let a = null;
  let b = null;

  function finish(pagePts) {
    const o = selected();
    if (!o) return;
    const screen = simplify(pagePts.map(toScreen), 0.7);
    if (screen.length < 3) return;
    const flat = [];
    for (const s of screen) {
      const [u, v] = pageToUv(o, ...toPage(s));
      flat.push(round(u), round(v));
    }
    addCut({ mode: tool.mode, pts: flat });
  }

  const tool = {
    shape,
    mode,
    ghost: true,
    down(page) {
      if (tool.shape === 'free' || tool.shape === 'subject') pts = [page];
      else if (tool.shape !== 'poly') a = b = page;
    },
    move(page, screen) {
      if ((tool.shape === 'free' || tool.shape === 'subject') && pts.length) {
        if (dist(toScreen(pts[pts.length - 1]), screen) > 2) pts.push(page);
      } else if (a) b = page;
    },
    up(page, screen, moved) {
      if (tool.shape === 'subject') {
        const o = selected();
        const loop = moved && pts.length > 4 ? simplify(pts.map(toScreen), 2).map(toPage) : [page];
        const clamp = (n) => Math.min(1, Math.max(0, n));
        if (o) onSubject(loop.map((p) => pageToUv(o, ...p).map(clamp)));
        pts = [];
      } else if (tool.shape === 'free') {
        if (pts.length > 4) finish(pts);
        pts = [];
      } else if (tool.shape === 'poly') {
        if (moved) return;
        if (pts.length >= 3 && dist(toScreen(pts[0]), screen) < 24) tool.close();
        else {
          pts.push(page);
          onPoints(pts.length);
        }
      } else {
        if (a && b && dist(toScreen(a), toScreen(b)) > 8) finish(boxShape(tool.shape, a, b));
        a = b = null;
      }
      requestDraw();
    },
    cancel() {
      if (tool.shape !== 'poly') pts = [];
      a = b = null;
      requestDraw();
    },
    close() {
      if (pts.length >= 3) finish(pts);
      tool.reset();
    },
    reset() {
      pts = [];
      a = b = null;
      onPoints(0);
      requestDraw();
    },
    draw(ctx) {
      let shape = null;
      let closed = true;
      if (a && b) shape = boxShape(tool.shape, a, b).map(toScreen);
      else if (pts.length) {
        shape = pts.map(toScreen);
        closed = tool.shape === 'free';
      }
      if (!shape) return;
      ctx.save();
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.beginPath();
      shape.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
      if (closed) {
        ctx.closePath();
        ctx.fillStyle = colors['ruby-fill'];
        ctx.fill();
      }
      ctx.strokeStyle = colors.halo;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = colors.ruby;
      ctx.lineWidth = 2;
      ctx.stroke();
      if (tool.shape === 'poly') {
        shape.forEach((p, i) => {
          ctx.beginPath();
          ctx.arc(...p, i ? 4 : 9, 0, Math.PI * 2);
          ctx.fillStyle = i ? colors.ruby : colors['ruby-fill'];
          ctx.fill();
          ctx.strokeStyle = colors.ruby;
          ctx.lineWidth = 2;
          ctx.stroke();
        });
      }
      ctx.restore();
    },
  };
  return tool;
}

// Tap another object; onPick gets it.
export function pickTool(onPick, onMiss) {
  return {
    up(page, screen, moved) {
      if (moved) return;
      const o = otherAt(page);
      if (o) onPick(o);
      else onMiss?.();
    },
  };
}

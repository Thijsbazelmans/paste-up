// Tools that take over one finger on the board: cutting shapes, adjusting cuts,
// and picking the object to clip to. Shapes are drawn in page space, so zooming
// mid-shape is fine.
//
// A cut remembers its shape. Rectangles, ellipses and freehand loops sit in a
// frame (three corners in picture space) that can be resized, turned and moved;
// a polygon's points can be dragged, added and removed.
import { toScreen, toPage, selected, addCut, otherAt, colors, requestDraw, antLine, shadePattern, pixelSquare, drawSprite, KNOB, GRIP, commit, E } from './editor.js';
import { pageToUv, uvToPage, inPoly } from './doc.js';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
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

export const SHAPES = {
  adjust: { label: 'Adjust', hint: { keep: 'Tap a cut to adjust it.', remove: 'Tap a cut to adjust it.' } },
  subject: { label: 'Subject', hint: { keep: 'Tap what you want to keep, or draw loosely around it.', remove: 'Tap what you want to cut away, or draw loosely around it.' } },
  free: { label: 'Freehand', hint: { keep: 'Draw around what you want to keep.', remove: 'Draw around what you want to cut away.' } },
  rect: { label: 'Rectangle', hint: { keep: 'Drag across what you want to keep.', remove: 'Drag across what you want to cut away.' } },
  ellipse: { label: 'Ellipse', hint: { keep: 'Drag across what you want to keep.', remove: 'Drag across what you want to cut away.' } },
  poly: { label: 'Polygon', hint: { keep: 'Tap the corners. Tap the first one again to close.', remove: 'Tap the corners. Tap the first one again to close.' } },
};

const ADJUST_HINT = {
  frame: 'Drag a corner to resize it, the knob to turn it, the middle to move it.',
  poly: 'Drag the points. Drag a small square to add one; tap a point twice to remove it.',
};

// ---- the geometry of a cut ----

// Cuts from before shapes were remembered: few points is a polygon, many is freehand.
export const kind = (c) => c.shape || (c.pts.length > 24 ? 'free' : 'poly');

function pagePts(o, c) {
  const out = [];
  for (let i = 0; i < c.pts.length; i += 2) out.push(uvToPage(o, c.pts[i], c.pts[i + 1]));
  return out;
}

const toUv = (o, pts) => pts.flatMap((p) => pageToUv(o, ...p).map(round));

// A frame on the page: corner O and the edges X (along the top) and Y (down the side).
function pageFrame(o, c) {
  if (c.frame) {
    const f = c.frame;
    const O = uvToPage(o, f[0], f[1]);
    return { O, X: sub(uvToPage(o, f[2], f[3]), O), Y: sub(uvToPage(o, f[4], f[5]), O) };
  }
  // no frame yet: the box around the cut, square to the page
  const P = pagePts(o, c);
  const xs = P.map((p) => p[0]);
  const ys = P.map((p) => p[1]);
  const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  return { O: [x0, y0], X: [Math.max(1, x1 - x0), 0], Y: [0, Math.max(1, y1 - y0)] };
}

const frameUv = (o, F) => toUv(o, [F.O, add(F.O, F.X), add(F.O, F.Y)]);
const frameCorners = (F) => [F.O, add(F.O, F.X), add(add(F.O, F.X), F.Y), add(F.O, F.Y)];
const frameCentre = (F) => add(F.O, [(F.X[0] + F.Y[0]) / 2, (F.X[1] + F.Y[1]) / 2]);

// The outline of a rectangle or ellipse, from its frame (in picture space).
function framePts(shape, f) {
  const [u0, v0, u1, v1, u3, v3] = f;
  if (shape === 'rect') return [u0, v0, u1, v1, u1 + u3 - u0, v1 + v3 - v0, u3, v3].map(round);
  const [cu, cv] = [(u1 + u3) / 2, (v1 + v3) / 2];
  const [xu, xv, yu, yv] = [(u1 - u0) / 2, (v1 - v0) / 2, (u3 - u0) / 2, (v3 - v0) / 2];
  const out = [];
  for (let i = 0; i < 72; i++) {
    const t = (i / 72) * Math.PI * 2;
    out.push(round(cu + Math.cos(t) * xu + Math.sin(t) * yu), round(cv + Math.cos(t) * xv + Math.sin(t) * yv));
  }
  return out;
}

// The cut c0, with its frame moved from F0 to F1.
function reframed(o, c0, F0, F1) {
  const shape = kind(c0);
  const frame = frameUv(o, F1);
  if (shape !== 'free') return { ...c0, shape, frame, pts: framePts(shape, frame) };
  // freehand: every point keeps its place within the frame
  const det = F0.X[0] * F0.Y[1] - F0.X[1] * F0.Y[0];
  if (Math.abs(det) < 1e-9) return c0;
  const moved = pagePts(o, c0).map((p) => {
    const [dx, dy] = sub(p, F0.O);
    const s = (dx * F0.Y[1] - dy * F0.Y[0]) / det;
    const t = (F0.X[0] * dy - F0.X[1] * dx) / det;
    return [F1.O[0] + s * F1.X[0] + t * F1.Y[0], F1.O[1] + s * F1.X[1] + t * F1.Y[1]];
  });
  return { ...c0, shape, frame, pts: toUv(o, moved) };
}

// Drag corner k to p; the opposite corner stays where it is.
const OFF = [[0, 0], [1, 0], [1, 1], [0, 1]];
function resizeFrame(F, k, p, min) {
  const [si, ti] = OFF[k];
  const [sj, tj] = OFF[(k + 2) % 4];
  const lx = Math.hypot(...F.X) || 1;
  const ly = Math.hypot(...F.Y) || 1;
  const ux = [F.X[0] / lx, F.X[1] / lx];
  const uy = [F.Y[0] / ly, F.Y[1] / ly];
  const fixed = [F.O[0] + F.X[0] * sj + F.Y[0] * tj, F.O[1] + F.X[1] * sj + F.Y[1] * tj];
  const d = sub(p, fixed);
  const w = Math.max(min, (d[0] * ux[0] + d[1] * ux[1]) * (si - sj));
  const h = Math.max(min, (d[0] * uy[0] + d[1] * uy[1]) * (ti - tj));
  const X = [ux[0] * w, ux[1] * w];
  const Y = [uy[0] * h, uy[1] * h];
  return { O: [fixed[0] - X[0] * sj - Y[0] * tj, fixed[1] - X[1] * sj - Y[1] * tj], X, Y };
}

// Turn by da around the middle; clicks onto square angles when it comes close.
function turnFrame(F, da) {
  const a = Math.atan2(F.X[1], F.X[0]) + da;
  const q = Math.PI / 2;
  const near = Math.round(a / q) * q;
  if (Math.abs(a - near) < 0.05) da += near - a;
  const [c, s] = [Math.cos(da), Math.sin(da)];
  const rot = (v) => [v[0] * c - v[1] * s, v[0] * s + v[1] * c];
  const C = frameCentre(F);
  return { O: add(C, rot(sub(F.O, C))), X: rot(F.X), Y: rot(F.Y) };
}

function area(pts) {
  let a = 0;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) a += (pts[j] + pts[i]) * (pts[j + 1] - pts[i + 1]);
  return Math.abs(a / 2);
}

function segDist(p, a, b) {
  const [dx, dy] = sub(b, a);
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return dist(p, [a[0] + t * dx, a[1] + t * dy]);
}

// The cut under a finger: the smallest one it is inside, else the nearest outline.
function cutAt(o, page, screen) {
  const [u, v] = pageToUv(o, ...page);
  let best = -1;
  let size = Infinity;
  o.cuts.forEach((c, i) => {
    if (inPoly(c.pts, u, v) && area(c.pts) < size) {
      best = i;
      size = area(c.pts);
    }
  });
  if (best >= 0) return best;
  let near = 18;
  o.cuts.forEach((c, i) => {
    const P = pagePts(o, c).map(toScreen);
    P.forEach((a, j) => {
      const d = segDist(screen, a, P[(j + 1) % P.length]);
      if (d < near) {
        near = d;
        best = i;
      }
    });
  });
  return best;
}

// Where the handles of a cut are on screen.
function handlesOf(o, c) {
  const out = [];
  if (kind(c) === 'poly') {
    const P = pagePts(o, c).map(toScreen);
    P.forEach((at, i) => out.push({ type: 'vertex', i, at }));
    const n = P.length;
    out.push({ type: 'grip', at: [P.reduce((s, p) => s + p[0], 0) / n, P.reduce((s, p) => s + p[1], 0) / n] });
    P.forEach((at, i) => out.push({ type: 'mid', i, at: mid(at, P[(i + 1) % n]) }));
    return out;
  }
  const F = pageFrame(o, c);
  const S = frameCorners(F).map(toScreen);
  S.forEach((at, i) => out.push({ type: 'corner', i, at }));
  const ctr = toScreen(frameCentre(F));
  const top = mid(S[0], S[1]);
  const len = dist(top, ctr) || 1;
  out.push({ type: 'knob', at: [top[0] + ((top[0] - ctr[0]) / len) * 30, top[1] + ((top[1] - ctr[1]) / len) * 30], top });
  out.push({ type: 'grip', at: ctr });
  return out;
}

function handleAt(o, c, screen) {
  let best = null;
  let near = Infinity;
  for (const h of handlesOf(o, c)) {
    const d = dist(h.at, screen);
    // points and corners win over the rest, and the small squares only count up close
    const reach = h.type === 'mid' ? 14 : 22;
    const rank = d + (h.type === 'mid' ? 30 : h.type === 'grip' ? 12 : 0);
    if (d < reach && rank < near) {
      best = h;
      near = rank;
    }
  }
  return best;
}

// ---- the tool ----

export function cutTool({ shape = 'free', mode = 'keep', onPoints = () => {}, onSubject = () => {}, onActive = () => {} } = {}) {
  let pts = []; // page points of a shape being drawn
  let a = null;
  let b = null;
  let active = -1; // the cut being adjusted, an index into the selected object's cuts
  let owner = null; // ... of this object
  let edit = null; // an adjustment in progress
  let lastTap = { i: -1, t: 0 };

  const activeCut = () => {
    const o = selected();
    if (!o || o.id !== owner || !o.cuts[active]) return null;
    return o.cuts[active];
  };

  function setActive(i) {
    const o = selected();
    const next = o && o.cuts[i] ? i : -1;
    if (next === active && o?.id === owner) return;
    active = next;
    owner = o?.id ?? null;
    onActive(active);
  }

  function finish(pagePts, box) {
    const o = selected();
    if (!o) return;
    let cut;
    if (box) {
      // a rectangle or ellipse: its frame is the box it was dragged across
      const [x0, y0] = [Math.min(box[0][0], box[1][0]), Math.min(box[0][1], box[1][1])];
      const [x1, y1] = [Math.max(box[0][0], box[1][0]), Math.max(box[0][1], box[1][1])];
      const frame = frameUv(o, { O: [x0, y0], X: [x1 - x0, 0], Y: [0, y1 - y0] });
      cut = { mode: tool.mode, shape: tool.shape, frame, pts: framePts(tool.shape, frame) };
    } else {
      const screen = simplify(pagePts.map(toScreen), tool.shape === 'poly' ? 0 : 0.7);
      if (screen.length < 3) return;
      cut = { mode: tool.mode, shape: tool.shape, pts: toUv(o, screen.map(toPage)) };
      if (tool.shape === 'free') cut.frame = frameUv(o, pageFrame(o, cut));
    }
    active = o.cuts.length;
    owner = o.id;
    addCut(cut);
    onActive(active);
  }

  // Start adjusting: a handle of the active cut, or (adjusting) anywhere on a cut.
  function startEdit(page, screen) {
    const o = selected();
    let c = activeCut();
    let h = c && handleAt(o, c, screen);
    if (!h && tool.shape === 'adjust') {
      setActive(cutAt(o, page, screen));
      c = activeCut();
      if (c) h = { type: 'grip', at: screen };
    }
    if (!h) return false;
    if (h.type === 'mid') {
      // a new point halfway along the edge, then drag it
      const pts2 = [...c.pts];
      pts2.splice(2 * (h.i + 1), 0, ...pageToUv(o, ...toPage(h.at)).map(round));
      c = { ...c, shape: 'poly', pts: pts2 };
      o.cuts[active] = c;
      h = { type: 'vertex', i: h.i + 1, at: h.at, added: true };
    }
    edit = { h, c0: c, F0: kind(c) === 'poly' ? null : pageFrame(o, c), start: page, off: sub(toPage(h.at), page), changed: Boolean(h.added) };
    if (h.type === 'knob') {
      const C = frameCentre(edit.F0);
      edit.a0 = Math.atan2(page[1] - C[1], page[0] - C[0]);
    }
    return true;
  }

  function moveEdit(page) {
    const o = selected();
    if (!o || !o.cuts[active]) return;
    const { h, c0, F0 } = edit;
    const p = add(page, edit.off);
    const d = sub(page, edit.start);
    let c = c0;
    if (h.type === 'vertex') {
      const pts2 = [...c0.pts];
      [pts2[2 * h.i], pts2[2 * h.i + 1]] = pageToUv(o, ...p).map(round);
      c = { ...c0, shape: 'poly', pts: pts2 };
    } else if (h.type === 'grip') {
      if (F0) c = reframed(o, c0, F0, { ...F0, O: add(F0.O, d) });
      else c = { ...c0, shape: 'poly', pts: toUv(o, pagePts(o, c0).map((q) => add(q, d))) };
    } else if (h.type === 'corner') {
      c = reframed(o, c0, F0, resizeFrame(F0, h.i, p, 12 / E.view.z));
    } else if (h.type === 'knob') {
      const C = frameCentre(F0);
      c = reframed(o, c0, F0, turnFrame(F0, Math.atan2(page[1] - C[1], page[0] - C[0]) - edit.a0));
    }
    o.cuts[active] = c;
    edit.changed = true;
  }

  function endEdit(moved) {
    const o = selected();
    const { h } = edit;
    let changed = moved || Boolean(h.added);
    if (!moved && h.type === 'vertex' && !h.added) {
      // a second tap on a point takes it away; a polygon keeps at least three
      const now = performance.now();
      const c = o.cuts[active];
      if (lastTap.i === h.i && now - lastTap.t < 400 && c && c.pts.length > 6) {
        const pts2 = [...c.pts];
        pts2.splice(2 * h.i, 2);
        o.cuts[active] = { ...c, shape: 'poly', pts: pts2 };
        changed = true;
        lastTap = { i: -1, t: 0 };
      } else lastTap = { i: h.i, t: now };
    }
    if (!changed && o.cuts[active]) o.cuts[active] = edit.c0;
    edit = null;
    if (changed) commit();
  }

  const tool = {
    shape,
    mode,
    ghost: true,
    get active() {
      return activeCut() ? active : -1;
    },
    hint() {
      const c = activeCut();
      if (!c || pts.length) return null;
      return kind(c) === 'poly' ? ADJUST_HINT.poly : ADJUST_HINT.frame;
    },
    // in Adjust, the radio buttons switch the chosen cut between keeping and cutting away
    setActiveMode(m) {
      const o = selected();
      const c = activeCut();
      if (!c || c.mode === m) return;
      o.cuts[active] = { ...c, mode: m };
      commit();
    },
    removeActive() {
      const o = selected();
      if (!activeCut()) return;
      o.cuts.splice(active, 1);
      active = -1;
      onActive(-1);
      commit();
    },
    down(page, screen) {
      const drawingPoly = tool.shape === 'poly' && pts.length;
      if (!drawingPoly && startEdit(page, screen)) return;
      if (tool.shape === 'adjust') return;
      setActive(-1);
      if (tool.shape === 'free' || tool.shape === 'subject') pts = [page];
      else if (tool.shape !== 'poly') a = b = page;
    },
    move(page, screen) {
      if (edit) {
        moveEdit(page);
        return;
      }
      if ((tool.shape === 'free' || tool.shape === 'subject') && pts.length) {
        if (dist(toScreen(pts[pts.length - 1]), screen) > 2) pts.push(page);
      } else if (a) b = page;
    },
    up(page, screen, moved) {
      if (edit) {
        endEdit(moved);
        requestDraw();
        return;
      }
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
      } else if (tool.shape !== 'adjust') {
        if (a && b && dist(toScreen(a), toScreen(b)) > 8) finish(null, [a, b]);
        a = b = null;
      }
      requestDraw();
    },
    cancel() {
      if (edit) {
        const o = selected();
        if (o && o.cuts[active]) o.cuts[active] = edit.c0;
        edit = null;
      }
      if (tool.shape !== 'poly') pts = [];
      a = b = null;
      requestDraw();
    },
    close() {
      if (pts.length >= 3) finish(pts);
      tool.reset();
    },
    // forget a shape half drawn; the cut being adjusted stays chosen
    reset() {
      pts = [];
      a = b = null;
      onPoints(0);
      requestDraw();
    },
    draw(ctx) {
      const o = selected();
      if (!o) return;
      // in Adjust, every cut shows faintly, so there is something to tap
      if (tool.shape === 'adjust') {
        o.cuts.forEach((c, i) => i !== tool.active && antLine(ctx, pagePts(o, c).map(toScreen), { color: colors.cut, dash: 2 }));
      }
      const c = activeCut();
      if (c && !pts.length && !a) drawAdjust(ctx, o, c);
      drawShape(ctx);
    },
  };

  function drawAdjust(ctx, o, c) {
    antLine(ctx, pagePts(o, c).map(toScreen), { color: colors.cut });
    const hs = handlesOf(o, c);
    if (kind(c) !== 'poly') {
      const F = pageFrame(o, c);
      if (kind(c) !== 'rect') antLine(ctx, frameCorners(F).map(toScreen), { dash: 2 });
      const knob = hs.find((h) => h.type === 'knob');
      antLine(ctx, [knob.top, knob.at], { closed: false });
    }
    for (const h of hs) {
      if (h.type === 'mid') pixelSquare(ctx, ...h.at, 8, false);
      else if (h.type === 'vertex' || h.type === 'corner') pixelSquare(ctx, ...h.at, 10, true);
      else if (h.type === 'knob') drawSprite(ctx, KNOB, ...h.at);
      else if (h.type === 'grip' && !edit) drawSprite(ctx, GRIP, ...h.at);
    }
  }

  function drawShape(ctx) {
    let shape = null;
    let closed = true;
    if (a && b) {
      const [x0, y0, x1, y1] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
      const F = { O: [x0, y0], X: [x1 - x0, 0], Y: [0, y1 - y0] };
      if (tool.shape === 'rect') shape = frameCorners(F);
      else {
        const C = frameCentre(F);
        shape = Array.from({ length: 72 }, (_, i) => {
          const t = (i / 72) * Math.PI * 2;
          return [C[0] + (Math.cos(t) * F.X[0]) / 2, C[1] + (Math.sin(t) * F.Y[1]) / 2];
        });
      }
      shape = shape.map(toScreen);
    } else if (pts.length) {
      shape = pts.map(toScreen);
      closed = tool.shape === 'free';
    }
    if (!shape) return;
    if (closed) {
      ctx.beginPath();
      shape.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
      ctx.closePath();
      ctx.fillStyle = shadePattern(ctx);
      ctx.fill();
    }
    antLine(ctx, shape, { closed, color: colors.cut });
    // the corners of a polygon; tap the big first one to close it
    if (tool.shape === 'poly') shape.forEach(([x, y], i) => pixelSquare(ctx, x, y, i ? 8 : 16, Boolean(i)));
  }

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

// Cuts as canvas clips, shared by drawing and by the edge effects.
const paths = new WeakMap();

// One cut as a path in the object's own units. Every shape runs the same way round,
// so the 'keep' shapes together fill as their union (nonzero); a 'remove' cut keeps
// everything outside its shape: a big frame plus the shape, even-odd.
function cutPath(o, c) {
  const cached = paths.get(c);
  if (cached && cached.w === o.w && cached.h === o.h) return cached.path;
  const path = new Path2D();
  if (c.mode === 'remove') path.rect(-o.w * 2, -o.h * 2, o.w * 4, o.h * 4);
  const n = c.pts.length / 2;
  let turn = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) turn += (c.pts[2 * j] - c.pts[2 * i]) * (c.pts[2 * j + 1] + c.pts[2 * i + 1]) * o.w * o.h;
  const back = turn < 0;
  for (let k = 0; k < n; k++) {
    const i = back ? n - 1 - k : k;
    const x = (c.pts[2 * i] - 0.5) * o.w;
    const y = (c.pts[2 * i + 1] - 0.5) * o.h;
    if (k) path.lineTo(x, y);
    else path.moveTo(x, y);
  }
  path.closePath();
  paths.set(c, { path, w: o.w, h: o.h });
  return path;
}

// What shows of a picture: everything inside any 'keep' shape (all of it when there
// are none), minus everything inside any 'remove' shape.
export function clipCuts(ctx, o) {
  const keeps = o.cuts.filter((c) => c.mode !== 'remove');
  if (keeps.length === 1) ctx.clip(cutPath(o, keeps[0]));
  else if (keeps.length) {
    const all = new Path2D();
    for (const c of keeps) all.addPath(cutPath(o, c));
    ctx.clip(all, 'nonzero');
  }
  for (const c of o.cuts) if (c.mode === 'remove') ctx.clip(cutPath(o, c), 'evenodd');
}

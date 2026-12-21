// Drawing objects: cuts are canvas clips, a clip to another object is a
// composite on a scratch canvas. Used on screen, for thumbnails and for export.
import { objectTexture, canvas, release, loadImage, freeImage, ready, tex } from './images.js';
import { byId, bgColor } from './doc.js';
import { assets } from './store.js';

const paths = new WeakMap();

function cutPath(o, c) {
  const cached = paths.get(c);
  if (cached && cached.w === o.w && cached.h === o.h) return cached.path;
  const path = new Path2D();
  // a 'remove' cut keeps everything outside the shape: a big frame plus the shape, even-odd
  if (c.mode === 'remove') path.rect(-o.w * 2, -o.h * 2, o.w * 4, o.h * 4);
  for (let i = 0; i < c.pts.length; i += 2) {
    const x = (c.pts[i] - 0.5) * o.w;
    const y = (c.pts[i + 1] - 0.5) * o.h;
    if (i) path.lineTo(x, y);
    else path.moveTo(x, y);
  }
  path.closePath();
  paths.set(c, { path, w: o.w, h: o.h });
  return path;
}

export function paint(ctx, o, img) {
  ctx.save();
  ctx.translate(o.x, o.y);
  ctx.rotate(o.r);
  ctx.scale(o.s * (o.fx ? -1 : 1), o.s * (o.fy ? -1 : 1));
  for (const c of o.cuts) ctx.clip(cutPath(o, c), c.mode === 'remove' ? 'evenodd' : 'nonzero');
  ctx.drawImage(img, -o.w / 2, -o.h / 2, o.w, o.h);
  ctx.restore();
}

let scratch;

// base: the page → canvas transform, [a, b, c, d, e, f]
export function drawObjects(ctx, doc, base, texFor) {
  for (const o of doc.objects) {
    if (o.hidden) continue;
    const img = texFor(o);
    if (!img) continue;
    const target = o.clip && byId(doc, o.clip.to);
    if (!target) {
      ctx.setTransform(...base);
      paint(ctx, o, img);
      continue;
    }
    const timg = texFor(target);
    if (!timg && !o.clip.invert) continue;
    const { width: W, height: H } = ctx.canvas;
    if (!scratch) scratch = canvas(W, H);
    if (scratch.width !== W || scratch.height !== H) {
      scratch.width = W;
      scratch.height = H;
    }
    const l = scratch.getContext('2d');
    l.setTransform(1, 0, 0, 1, 0, 0);
    l.globalCompositeOperation = 'source-over';
    l.clearRect(0, 0, W, H);
    l.imageSmoothingQuality = 'high';
    l.setTransform(...base);
    paint(l, o, img);
    if (timg) {
      // the target's own clip is ignored: a stencil is its picture, cuts and matte
      l.globalCompositeOperation = o.clip.invert ? 'destination-out' : 'destination-in';
      paint(l, target, timg);
      l.globalCompositeOperation = 'source-over';
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(scratch, 0, 0);
  }
}

// The picture at the size it is drawn in the output, from the original when the
// working copy is too small for it.
async function sourceFor(o, scale, originals) {
  await ready(o.asset);
  if (o.matte) await ready(o.matte);
  const work = tex(o.asset);
  const need = o.w * o.s * scale;
  if (!originals || !work || need <= work.img.naturalWidth * 1.05) return { img: objectTexture(o) };
  const rec = await assets.get(o.asset);
  let img;
  try {
    img = await loadImage(rec.original);
  } catch {
    return { img: objectTexture(o) };
  }
  if (!o.matte && need >= img.naturalWidth) return { img, free: () => freeImage(img) };
  const k = Math.min(1, need / img.naturalWidth);
  const c = canvas(img.naturalWidth * k, img.naturalHeight * k);
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, 0, 0, c.width, c.height);
  freeImage(img);
  if (o.matte) {
    x.globalCompositeOperation = 'destination-in';
    x.drawImage(tex(o.matte).img, 0, 0, c.width, c.height);
  }
  return { img: c, free: () => release(c) };
}

// The finished page as a canvas.
export async function renderPage(doc, { scale = 1, originals = false, opaque = false } = {}) {
  const c = canvas(doc.page.w * scale, doc.page.h * scale);
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  const color = bgColor(doc.page) || (opaque ? '#ffffff' : null);
  if (color) {
    x.fillStyle = color;
    x.fillRect(0, 0, c.width, c.height);
  }
  const sources = new Map();
  try {
    for (const o of doc.objects) sources.set(o.id, await sourceFor(o, scale, originals));
    drawObjects(x, doc, [scale, 0, 0, scale, 0, 0], (o) => sources.get(o.id)?.img);
  } finally {
    for (const s of sources.values()) s.free?.();
    if (scratch) release(scratch);
    scratch = null;
  }
  return c;
}

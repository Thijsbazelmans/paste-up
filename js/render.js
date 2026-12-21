// Drawing objects: cuts are canvas clips, a clip to another object is a
// composite on a scratch canvas, and a layer's look (tone, blend, edges) is
// applied here. Used on screen, for thumbnails and for export.
import { objectTexture, canvas, release, loadImage, freeImage, ready, tex } from './images.js';
import { byId, bgColor } from './doc.js';
import { assets } from './store.js';
import { clipCuts } from './clips.js';
import { textTexture, drawText } from './text.js';
import { toneTexture, toneLut, applyTone, edgeLayers, clearEdges, shadowOf } from './effects.js';

export const BLENDS = [
  { id: null, label: 'Normal', op: 'source-over' },
  { id: 'multiply', label: 'Multiply', op: 'multiply' },
  { id: 'screen', label: 'Screen', op: 'screen' },
];
const opOf = (o) => BLENDS.find((b) => b.id === o.blend)?.op || 'source-over';

// What to draw for a layer on screen, at `need` pixels to its unit.
export function textureFor(o, need = 1) {
  const base = o.type === 'text' ? textTexture(o, need) : objectTexture(o);
  return base && o.tone ? toneTexture(o, base) : base;
}

function place(ctx, o) {
  ctx.translate(o.x, o.y);
  ctx.rotate(o.r);
  ctx.scale(o.s * (o.fx ? -1 : 1), o.s * (o.fy ? -1 : 1));
}

export function paint(ctx, o, img) {
  ctx.save();
  place(ctx, o);
  clipCuts(ctx, o);
  ctx.drawImage(img, -o.w / 2, -o.h / 2, o.w, o.h);
  ctx.restore();
}

// The layer with its shadow and paper margin under it. ctx is in page units.
function paintLook(ctx, o, img, opts) {
  const fx = (o.edge || o.shadow) && opts.plain !== o.id
    ? edgeLayers(o, img, o.s * opts.px, opts)
    : null;
  if (fx) {
    const rect = [-o.w / 2 - fx.pad, -o.h / 2 - fx.pad, fx.W / fx.k, fx.H / fx.k];
    if (fx.shadow) {
      // the light comes from the top left of the page, whichever way the layer turns
      const sh = shadowOf(o);
      ctx.save();
      ctx.globalAlpha = sh.alpha;
      ctx.translate(sh.dx, sh.dy);
      place(ctx, o);
      ctx.drawImage(fx.shadow, ...rect);
      ctx.restore();
    }
    if (fx.edge) {
      ctx.save();
      place(ctx, o);
      ctx.drawImage(fx.edge, ...rect);
      ctx.restore();
    }
  }
  paint(ctx, o, img);
}

let scratch;

// base: the page → canvas transform, [a, b, c, d, e, f]
// opts.px: canvas pixels to a page pixel; opts.cache: edge layers by layer;
// opts.plain: a layer to draw without edges (it is being cut); opts.live: a finger is down.
export function drawObjects(ctx, doc, base, texFor, opts = {}) {
  const o2 = { px: base[0], cache: new Map(), ...opts };
  for (const o of doc.objects) {
    if (o.hidden) continue;
    const img = texFor(o);
    if (!img) continue;
    const op = opOf(o);
    const target = o.clip && byId(doc, o.clip.to);
    // a blended layer with edges blends as one sheet: put together first, then blended
    const sheet = op !== 'source-over' && (o.edge || o.shadow);
    if (!target && !sheet) {
      ctx.setTransform(...base);
      ctx.globalCompositeOperation = op;
      paintLook(ctx, o, img, o2);
      ctx.globalCompositeOperation = 'source-over';
      continue;
    }
    const timg = target && texFor(target);
    if (target && !timg && !o.clip.invert) continue;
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
    paintLook(l, o, img, o2);
    if (timg) {
      // the target's own clip is ignored: a stencil is its picture, cuts and matte
      l.globalCompositeOperation = o.clip.invert ? 'destination-out' : 'destination-in';
      paint(l, target, timg);
      l.globalCompositeOperation = 'source-over';
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = op;
    ctx.drawImage(scratch, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  }
}

// The layer at the size it is drawn in the output, from the original picture
// when the working copy is too small for it.
async function sourceFor(o, scale, originals) {
  if (o.type === 'text') {
    const c = drawText(o, Math.min(o.s * scale * 1.05, 8192 / Math.max(o.w, o.h)));
    if (o.tone) applyTone(c, toneLut(o));
    return { img: c, free: () => release(c) };
  }
  await ready(o.asset);
  if (o.matte) await ready(o.matte);
  const work = tex(o.asset);
  const need = o.w * o.s * scale;
  if (!originals || !work || need <= work.img.naturalWidth * 1.05) return { img: textureFor(o) };
  const rec = await assets.get(o.asset);
  let img;
  try {
    img = await loadImage(rec.original);
  } catch {
    return { img: textureFor(o) };
  }
  if (!o.matte && !o.tone && need >= img.naturalWidth) return { img, free: () => freeImage(img) };
  const k = Math.min(1, need / img.naturalWidth);
  const c = canvas(img.naturalWidth * k, img.naturalHeight * k);
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(img, 0, 0, c.width, c.height);
  freeImage(img);
  if (o.matte) {
    x.globalCompositeOperation = 'destination-in';
    x.drawImage(tex(o.matte).img, 0, 0, c.width, c.height);
    x.globalCompositeOperation = 'source-over';
  }
  // the same grey levels as on screen: worked out from the working copy
  if (o.tone) applyTone(c, toneLut(o, objectTexture(o)));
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
  const edges = new Map();
  try {
    for (const o of doc.objects) sources.set(o.id, await sourceFor(o, scale, originals));
    drawObjects(x, doc, [scale, 0, 0, scale, 0, 0], (o) => sources.get(o.id)?.img, { px: scale, cache: edges, max: originals ? 4096 : 1024 });
  } finally {
    for (const s of sources.values()) s.free?.();
    clearEdges(edges);
    if (scratch) release(scratch);
    scratch = null;
  }
  return c;
}

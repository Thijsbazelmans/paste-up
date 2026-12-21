// Cutting out a subject: Google's MagicTouch model (MediaPipe Interactive
// Segmenter, Apache 2.0) finds the thing you tap or draw around, on the device.
// Loaded on first use: the library and its WebAssembly from jsDelivr (about 14 MB)
// and the model from Hugging Face (about 30 MB). The service worker keeps both,
// so after the first time it works offline.
import { canvas, toBlob, alphaMap, release } from './images.js';
import { assets, uid } from './store.js';

const VERSION = '1.5.0';
const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
const MODEL = 'https://huggingface.co/litert-community/MediaPipe-InteractiveSegmenter-MagicTouch/resolve/main/interactive_segmentation.task';
const BRUSH = { point: 1, lasso: 3 }; // BrushMode.POSITIVE, BrushMode.LASSO

let loading = null;
let loaded = false;
let current = null; // the picture the segmenter has now

export const isLoaded = () => loaded;

export function loadSegmenter() {
  loading ??= (async () => {
    const { InteractiveSegmenter, FilesetResolver } = await import(`${BASE}/vision_bundle.mjs`);
    const files = await FilesetResolver.forVisionTasks(`${BASE}/wasm`);
    const seg = await InteractiveSegmenter.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL, delegate: 'CPU' } });
    loaded = true;
    return seg;
  })().catch((err) => {
    loading = null;
    throw err;
  });
  return loading;
}

// pts: [[u, v], ...] in 0..1 across the picture; one point is a tap, more is a loop.
// Returns a canvas the size of the picture, white where the subject is.
export async function findSubject(img, pts) {
  const seg = await loadSegmenter();
  if (current !== img) {
    seg.setImage(img);
    current = img;
  }
  const kind = pts.length > 1 ? 'lasso' : 'point';
  const mask = seg.segment([{ brushMode: BRUSH[kind], point: pts.map(([x, y]) => ({ x, y })), isCompleted: true }]);
  const { width, height } = mask;
  const p = mask.getAsFloat32Array();
  const c = canvas(width, height);
  const x = c.getContext('2d');
  const out = x.createImageData(width, height);
  for (let i = 0; i < p.length; i++) {
    // a soft but short edge, like a clean scissor cut seen up close
    const a = p[i] <= 0.4 ? 0 : p[i] >= 0.6 ? 255 : Math.round(((p[i] - 0.4) / 0.2) * 255);
    out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = 255;
    out.data[i * 4 + 3] = a;
  }
  mask.close();
  x.putImageData(out, 0, 0);
  return c;
}

// Combine a found subject with the matte the object already has, and store it.
// keep: add the subject to what shows. remove: take it away.
export async function newMatte(found, previous, w, h, mode) {
  const c = canvas(w, h);
  const x = c.getContext('2d');
  if (mode === 'keep') {
    if (previous) x.drawImage(previous, 0, 0, w, h);
    x.drawImage(found, 0, 0, w, h);
  } else {
    if (previous) x.drawImage(previous, 0, 0, w, h);
    else {
      x.fillStyle = '#fff';
      x.fillRect(0, 0, w, h);
    }
    x.globalCompositeOperation = 'destination-out';
    x.drawImage(found, 0, 0, w, h);
  }
  const map = alphaMap(c, w, h);
  const blob = await toBlob(c, 'image/png');
  release(c);
  release(found);
  if (!map.a.some((v) => v > 16)) return null;
  const id = uid();
  await assets.put({ id, kind: 'matte', original: blob, work: blob, w, h, abox: map.box });
  return id;
}

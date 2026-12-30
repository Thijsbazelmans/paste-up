// The screens: the page list (a Finder window), and the editor with its menu bar,
// tool palette and windows.
import { I } from './icons.js';
import * as store from './store.js';
import { importBlob, toBlob, release, tex, ready, canHold } from './images.js';
import * as ed from './editor.js';
import { cutTool, pickTool, SHAPES } from './cut.js';
import { newProject, PAGES, DPI, sizeProblem, BACKGROUNDS, byId } from './doc.js';
import { renderPage, BLENDS } from './render.js';
import { FONTS, INKS, STRIPS, inkColor, rasterText, refitText, loadFont, onOffer } from './text.js';
import { SAMPLES } from './samples.js';
import { BRIGHTNESSES, GREYS, colorAt, placeOf, cellAt, drawWheel } from './wheel.js';
import { TONES, ADJUST_RANGE, EDGES, SHADOWS, EDGE_RANGE, edgeOf, shadowOf } from './effects.js';
import { findSubject, newMatte, isLoaded } from './subject.js';
import { THEMES, applyTheme, startTheme, theme, onTheme } from './theme.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const slug = (s) => String(s || 'page').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'page';
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const VERSION = '1.6';

let screen = 'projects';
let doc = null; // the page being edited
let sheet = null; // the open window over the palette
const cut = { shape: 'subject', mode: 'keep', points: 0 };
const out = { format: 'png', scale: 1, file: null, url: null };

startTheme();

// ---- small things ------------------------------------------------------------

let toastTimer;
function toast(msg, ms = 3000) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}

function busy(msg) {
  $('#busy').hidden = !msg;
  $('#busyText').textContent = msg || '';
}

function when(t) {
  const d = new Date(t);
  const today = new Date().toDateString() === d.toDateString();
  return today
    ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}

function size(bytes) {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))}K`;
}

const inches = (n) => (n >= 1 ? `${n} inch` : `1/${Math.round(1 / n)} inch`);

const radio = (on, label, data, off = false) => `<button class="radio" type="button" role="radio" aria-checked="${on}" ${data} ${off ? 'disabled' : ''}>${on ? I.radioOn : I.radio}${label}</button>`;
const check = (on, label, data) => `<button class="check" type="button" role="checkbox" aria-checked="${on}" ${data}>${on ? I.checkOn : I.check}${label}</button>`;

function windowHtml(title, body, { close = true } = {}) {
  return `<div class="titlebar">${close ? '<button class="box close" type="button" data-done aria-label="Close"></button>' : ''}<h2 class="title">${title}</h2></div><div class="window-body">${body}</div>`;
}

// Share where the system can (the iPhone's share sheet saves to Photos), else download.
async function deliver(file) {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }
  download(file);
}

function download(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

// ---- the menu bar ----------------------------------------------------------------

function menus() {
  const colours = Object.entries(THEMES).map(([k, t]) => ({ label: t.label, checked: theme().key === k, run: () => applyTheme(k) }));
  const apple = { title: I.logo, aria: 'Paste-up', items: [{ label: 'About Paste-up…', run: aboutDialog }, '-', { head: 'Colours' }, ...colours] };
  if (screen === 'projects') {
    return [apple, { title: 'File', items: [
      { label: 'New page…', run: newPageDialog },
      { label: 'Open a saved page…', run: () => $('#filePicker').click() },
    ] }];
  }
  const o = ed.selected();
  return [
    apple,
    { title: 'File', items: [
      { label: 'All pages', run: () => (location.hash = '') },
      '-',
      { label: 'Add pictures…', run: () => $('#picker').click() },
      { label: 'Paste', key: '⌘V', run: pasteFromClipboard },
      { label: 'Add text', run: addText },
      '-',
      { label: 'Save as picture…', run: () => openSheet('export') },
      { label: 'Save as a file…', run: () => fileDialog(doc) },
    ] },
    { title: 'Edit', items: [
      { label: 'Undo', key: '⌘Z', disabled: !ed.history.canUndo(), run: () => ed.undo() },
      { label: 'Redo', key: '⇧⌘Z', disabled: !ed.history.canRedo(), run: () => ed.redo() },
      '-',
      { label: 'Duplicate', key: '⌘D', disabled: !o, run: () => ed.duplicate() },
      { label: 'Delete', key: '⌫', disabled: !o, run: () => ed.remove() },
      { label: 'Deselect', disabled: !o, run: () => ed.select(null) },
      { label: 'Lock', checked: Boolean(o?.locked), disabled: !o, run: () => ed.setLocked(o.id, !o.locked) },
      '-',
      ...(o?.type === 'text' ? [{ label: 'Edit text…', run: () => openSheet('text') }, { label: 'Rasterize', run: rasterize }] : []),
      { label: 'Look…', disabled: !o, run: () => openSheet('look') },
    ] },
    { title: 'Page', items: [
      { label: 'Size and paper…', run: () => openSheet('page') },
      { label: 'Layers…', run: () => openSheet('layers') },
    ] },
    { title: 'View', items: [
      { label: 'Page only', checked: ed.guides.pageOnly, run: () => ed.setGuides({ pageOnly: !ed.guides.pageOnly }) },
      '-',
      { label: 'Rulers', checked: ed.guides.rulers, run: () => ed.setGuides({ rulers: !ed.guides.rulers }) },
      { label: 'Grid', checked: ed.guides.grid, run: () => ed.setGuides({ grid: !ed.guides.grid }) },
      '-',
      { head: 'Grid every' },
      ...ed.STEPS.map((st) => ({ label: inches(st), checked: ed.guides.step === st, run: () => ed.setGuides({ grid: true, step: st }) })),
      '-',
      { label: 'Fit on screen', run: () => ed.fit() },
    ] },
  ];
}

let clockTimer;
function renderMenubar() {
  const m = menus();
  const right = screen === 'editor'
    ? `<button class="ico" type="button" data-act="undo" aria-label="Undo" ${ed.history.canUndo() ? '' : 'disabled'}>${I.undo}</button>
       <button class="ico" type="button" data-act="redo" aria-label="Redo" ${ed.history.canRedo() ? '' : 'disabled'}>${I.redo}</button>
       <button class="ico" type="button" data-act="export" aria-label="Save as picture">${I.share}</button>`
    : '<span class="m clock" aria-hidden="true"></span>';
  $('#menubar').innerHTML = m.map((x, i) =>
    `<button class="m" type="button" data-menu="${i}" aria-haspopup="menu" ${x.aria ? `aria-label="${x.aria}"` : ''}>${x.title}</button>`).join('') +
    `<span class="spacer"></span>${right}`;
  clearInterval(clockTimer);
  if (screen === 'projects') {
    const tick = () => {
      const c = $('#menubar .clock');
      if (c) c.textContent = new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    };
    tick();
    clockTimer = setInterval(tick, 15000);
  }
}

let openMenu = -1;
function showMenu(i) {
  const dd = $('#dropdown');
  const titles = [...document.querySelectorAll('#menubar [data-menu]')];
  titles.forEach((t, j) => t.classList.toggle('open', j === i));
  openMenu = i;
  if (i < 0) {
    dd.hidden = true;
    return;
  }
  const items = menus()[i].items;
  dd.innerHTML = items.map((it, j) => (it === '-' ? '<hr>' : it.head ? `<p class="head">${it.head}</p>`
    : `<button type="button" role="menuitem" data-item="${j}" class="${it.checked ? 'checked' : ''}" ${it.disabled ? 'disabled' : ''}><span>${it.label}</span>${it.key ? `<span class="key">${it.key}</span>` : ''}</button>`)).join('');
  dd.hidden = false;
  const r = titles[i].getBoundingClientRect();
  const w = dd.offsetWidth;
  dd.style.left = `${Math.max(4, Math.min(r.left, innerWidth - w - 6))}px`;
  dd.style.top = `${r.bottom - 2}px`;
}

$('#menubar').addEventListener('click', (e) => {
  const t = e.target.closest('[data-menu]');
  const a = e.target.closest('[data-act]');
  if (t) showMenu(openMenu === Number(t.dataset.menu) ? -1 : Number(t.dataset.menu));
  else if (a) {
    showMenu(-1);
    if (a.dataset.act === 'undo') ed.undo();
    else if (a.dataset.act === 'redo') ed.redo();
    else if (a.dataset.act === 'export') openSheet('export');
  }
});
// with a mouse, sliding along the bar switches menus, as it did
$('#menubar').addEventListener('pointerover', (e) => {
  const t = e.target.closest('[data-menu]');
  if (t && openMenu >= 0 && e.pointerType === 'mouse' && Number(t.dataset.menu) !== openMenu) showMenu(Number(t.dataset.menu));
});
$('#dropdown').addEventListener('click', (e) => {
  const b = e.target.closest('[data-item]');
  if (!b || b.disabled) return;
  const item = menus()[openMenu].items[b.dataset.item];
  showMenu(-1);
  item.run();
});
document.addEventListener('pointerdown', (e) => {
  if (openMenu >= 0 && !e.target.closest('#dropdown, #menubar')) showMenu(-1);
});

onTheme(() => {
  if (openMenu >= 0) showMenu(openMenu);
});

function aboutDialog() {
  dialog('About Paste-up', `<div class="window-body about">
      ${I.logo.replace('class="px"', 'class="px" style="width:64px;height:64px"')}
      <h2>Paste-up</h2>
      <p>Version ${VERSION}</p>
      <p>Cut, layer and paste up pictures.<br>Everything stays on this device.</p>
      <p class="note">Type: Pixelify Sans (SIL Open Font License).<br>Subject cut-out: Google MagicTouch (Apache 2.0).</p>
      <div class="foot"><button class="btn default" type="button" data-done>OK</button></div>
    </div>`, () => {});
}

// ---- the page list ---------------------------------------------------------------

const thumbUrls = [];

function miniPage(w, h, max = 40) {
  const k = max / Math.max(w, h);
  return `<i style="width:${Math.round(w * k)}px;height:${Math.round(h * k)}px"></i>`;
}

// Sizes in figures that can be told apart: a 5 in the app's own face reads as an S.
const sized = (s) => esc(s).replace(/\d+ × \d+/, '<span class="fig">$&</span>');

async function showProjects() {
  await leaveEditor();
  screen = 'projects';
  $('#editor').hidden = true;
  $('#projects').hidden = false;
  document.title = 'Paste-up';
  renderMenubar();
  const list = (await store.projects.all()).sort((a, b) => b.updated - a.updated);
  thumbUrls.splice(0).forEach((u) => URL.revokeObjectURL(u));
  $('#pageGrid').innerHTML =
    `<div class="item new"><button id="newPage" class="doc" type="button" style="aspect-ratio:1748/2480">${I.plus}<span>New page</span></button></div>` +
    list.map((p) => `
      <div class="item">
        <button class="doc" type="button" data-open="${p.id}" style="aspect-ratio:${p.page.w}/${p.page.h}" aria-label="Open ${esc(p.name)}"><img alt="" hidden></button>
        <div class="label"><span class="name">${esc(p.name)}</span><button class="more" type="button" data-more="${p.id}" aria-label="More for ${esc(p.name)}">${I.more}</button></div>
        <span class="date">${when(p.updated)}</span>
      </div>`).join('');
  const est = await navigator.storage?.estimate?.().catch(() => null);
  $('#info').innerHTML = `<span>${plural(list.length, 'page')}</span>${est ? `<span>${size(est.usage || 0)} in use</span><span>${size(Math.max(0, (est.quota || 0) - (est.usage || 0)))} available</span>` : ''}`;
  for (const p of list) {
    const blob = await store.thumbs.get(p.id);
    const img = document.querySelector(`[data-open="${p.id}"] img`);
    if (!blob || !img) continue;
    const url = URL.createObjectURL(blob);
    thumbUrls.push(url);
    img.src = url;
    img.hidden = false;
  }
}

$('#pageGrid').addEventListener('click', (e) => {
  const open = e.target.closest('[data-open]');
  const more = e.target.closest('[data-more]');
  if (e.target.closest('#newPage')) newPageDialog();
  else if (open) location.hash = `#/p/${open.dataset.open}`;
  else if (more) pageMenu(more.dataset.more);
});

function dialog(title, body, onClick) {
  const d = $('#dialog');
  d.innerHTML = `<div class="window"><div class="titlebar"><button class="box close" type="button" data-done aria-label="Close"></button><h2 class="title">${title}</h2></div>${body}</div>`;
  d.className = 'dialog';
  d.oninput = null;
  d.onkeydown = null;
  d.onclick = (e) => {
    if (e.target === d || e.target.closest('[data-done]')) d.close();
    else onClick(e, d);
  };
  d.showModal();
  return d;
}

function newPageDialog() {
  loadFont('vt323');
  dialog('New page', `<div class="window-body"><div class="sizes">${Object.entries(PAGES).map(([k, p]) =>
    `<button class="btn size" type="button" data-size="${k}">${miniPage(p.w, p.h)}${sized(p.label)}${p.note ? `<small>${sized(p.note)}</small>` : ''}</button>`).join('')}
    <button class="btn own" type="button" data-own>Custom size…</button></div></div>`,
  async (e, d) => {
    const make = async (size, own) => {
      const p = newProject(size, undefined, own);
      await store.projects.put(p);
      location.hash = `#/p/${p.id}`;
    };
    const b = e.target.closest('[data-size]');
    if (!b && !e.target.closest('[data-own]')) return;
    d.close();
    if (b) make(b.dataset.size);
    else sizeDialog(lastOwn(), 'Make the page', (own) => make('custom', own));
  });
}

// The custom size used last, on this device.
const OWN = 'paste-up-size';
function lastOwn() {
  try {
    const own = JSON.parse(localStorage.getItem(OWN));
    if (!sizeProblem(own.w, own.h)) return own;
  } catch { /* none yet */ }
  return { w: 5 * DPI, h: 7 * DPI, unit: 'in' };
}

const inInches = (px) => `${Number((px / DPI).toFixed(2))}`;

// Asks for a width and a height, in pixels or inches; the page itself is in pixels.
function sizeDialog({ w, h, unit = lastOwn().unit }, button, run) {
  const text = (px) => (!(px > 0) ? '' : unit === 'in' ? `${Number((px / DPI).toFixed(3))}` : `${px}`);
  const field = (key, label) => `<label class="field"><span>${label}</span><input type="text" inputmode="decimal" enterkeyhint="done" autocomplete="off" data-side="${key}"></label>`;
  const d = dialog('Custom size', `<div class="window-body">
      <div class="own-size">${field('w', 'Width')}<span>×</span>${field('h', 'Height')}<span class="preview" aria-hidden="true"></span></div>
      <div class="radios units" role="radiogroup" aria-label="Measured in"></div>
      <p class="note figures" role="status"></p>
      <div class="foot"><button class="btn" type="button" data-done>Cancel</button><button class="btn default" type="button" data-go>${button}</button></div>
    </div>`, (e) => {
    const u = e.target.closest('[data-unit]')?.dataset.unit;
    if (u && u !== unit) {
      unit = u;
      fill();
    } else if (e.target.closest('[data-go]')) go();
  });
  d.classList.add('high'); // so that the keyboard doesn't cover it
  const inputs = [...d.querySelectorAll('[data-side]')];
  const update = () => {
    const wrong = sizeProblem(w, h);
    d.querySelector('.note').textContent = wrong || (unit === 'in' ? `${w} × ${h} pixels, at ${DPI} dpi.` : `${inInches(w)} × ${inInches(h)} inches, at ${DPI} dpi.`);
    d.querySelector('[data-go]').disabled = Boolean(wrong);
    d.querySelector('.preview').innerHTML = wrong ? '' : miniPage(w, h, 44);
  };
  const fill = () => {
    d.querySelector('.units').innerHTML = `${radio(unit === 'px', 'Pixels', 'data-unit="px"')}${radio(unit === 'in', 'Inches', 'data-unit="in"')}`;
    inputs[0].value = text(w);
    inputs[1].value = text(h);
    update();
  };
  const go = () => {
    if (sizeProblem(w, h)) return;
    if (!canHold(w, h)) {
      d.querySelector('.note').textContent = 'This device can’t hold a page that big. 13 × 13 inches always fits.';
      return;
    }
    try {
      localStorage.setItem(OWN, JSON.stringify({ w, h, unit }));
    } catch { /* a private window: it isn't remembered */ }
    d.close();
    run({ w, h });
  };
  d.oninput = (e) => {
    // a comma is a decimal point on many keyboards
    const n = Number(e.target.value.trim().replace(',', '.'));
    const px = Number.isFinite(n) ? Math.round(unit === 'in' ? n * DPI : n) : 0;
    if (e.target.dataset.side === 'w') w = px;
    else h = px;
    update();
  };
  d.onkeydown = (e) => {
    if (e.key !== 'Enter' || !e.target.matches('[data-side]')) return;
    e.preventDefault();
    if (e.target === inputs[0]) inputs[1].focus();
    else go();
  };
  for (const i of inputs) i.addEventListener('focus', () => setTimeout(() => i.select()));
  fill();
}

async function pageMenu(id) {
  const p = await store.projects.get(id);
  if (!p) return;
  dialog(esc(p.name), `<div class="window-body"><div class="stack">
      <button class="btn" type="button" data-act="rename">Rename…</button>
      <button class="btn" type="button" data-act="duplicate">Duplicate</button>
      <button class="btn" type="button" data-act="file">Save as a file…</button>
      <button class="btn danger" type="button" data-act="delete">Delete…</button>
    </div></div>`,
  async (e, d) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'rename') {
      d.close();
      const name = prompt('Name this page', p.name)?.trim();
      if (!name) return;
      p.name = name;
      await store.projects.put(p);
      showProjects();
    } else if (act === 'duplicate') {
      d.close();
      const copy = { ...structuredClone(p), id: store.uid(), name: `${p.name} (copy)`, created: Date.now(), updated: Date.now() };
      await store.projects.put(copy);
      const thumb = await store.thumbs.get(p.id);
      if (thumb) await store.thumbs.put(thumb, copy.id);
      showProjects();
    } else if (act === 'file') {
      d.close();
      fileDialog(p);
    } else if (act === 'delete') {
      if (!confirm(`Delete “${p.name}”? This cannot be undone.`)) return;
      d.close();
      await store.projects.remove(p.id);
      await store.thumbs.remove(p.id);
      await store.collectGarbage();
      showProjects();
    }
  });
}

// Packing takes a moment; sharing needs a fresh tap, so it is a second button.
async function fileDialog(p) {
  if (p === doc) await saveNow();
  const d = dialog('Save as a file', '<div class="window-body"><span>Packing the page and its pictures…</span><div class="pole"></div></div>', () => {});
  let file;
  try {
    file = await packProject(p);
  } catch (err) {
    console.error(err);
    d.close();
    toast('Could not pack this page.');
    return;
  }
  d.querySelector('.window-body').innerHTML = `<p class="note">${esc(file.name)}, ${size(file.size)}. Keep it somewhere safe, like Files or iCloud Drive. <b>Open a saved page</b> in the File menu brings it back.</p>
    <div class="foot"><button class="link" type="button" data-act="download">Download</button><button class="btn default" type="button" data-act="share">Save…</button></div>`;
  d.onclick = (e) => {
    if (e.target === d || e.target.closest('[data-done]')) d.close();
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'share') deliver(file);
    else if (act === 'download') download(file);
  };
}

// A page file: the page as JSON with its original pictures inside.
const asDataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

async function packProject(p) {
  const ids = new Set();
  for (const o of p.objects) {
    if (o.asset) ids.add(o.asset);
    if (o.matte) ids.add(o.matte);
  }
  const parts = [`{"format":"paste-up","version":1,"project":${JSON.stringify(p)},"assets":{`];
  let first = true;
  for (const id of ids) {
    const a = await store.assets.get(id);
    if (!a) continue;
    const data = await asDataUrl(a.original);
    parts.push(`${first ? '' : ','}${JSON.stringify(id)}:${JSON.stringify({ kind: a.kind, w: a.w, h: a.h, abox: a.abox, data })}`);
    first = false;
  }
  parts.push('}}');
  return new File(parts, `${slug(p.name)}.pasteup`, { type: 'application/json' });
}

async function unpackProject(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error('That is not a saved page.');
  }
  if (data?.format !== 'paste-up' || !data.project) throw new Error('That is not a saved page.');
  for (const [id, a] of Object.entries(data.assets || {})) {
    if (await store.assets.get(id)) continue;
    const blob = await (await fetch(a.data)).blob();
    if (a.kind === 'matte') await store.assets.put({ id, kind: 'matte', original: blob, work: blob, w: a.w, h: a.h, abox: a.abox });
    else await importBlob(blob, '', id);
  }
  const p = { ...data.project, id: store.uid(), updated: Date.now() };
  await store.projects.put(p);
  return p;
}

$('#filePicker').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const p = await unpackProject(file);
    location.hash = `#/p/${p.id}`;
  } catch (err) {
    toast(err.message);
  }
});

// ---- the editor -----------------------------------------------------------------

async function openProject(id) {
  if (doc && doc.id !== id) await leaveEditor();
  const p = await store.projects.get(id);
  if (!p) {
    location.hash = '';
    return;
  }
  doc = p;
  screen = 'editor';
  $('#projects').hidden = true;
  $('#editor').hidden = false;
  $('#title').textContent = p.name;
  document.title = `${p.name} · Paste-up`;
  closeSheet();
  // the pixel face may not be in yet, and never needed more room
  for (const o of doc.objects) if (o.type === 'text' && FONTS[o.font]?.first && o.font !== 'pixel') refitText(o);
  ed.open(doc);
  refresh();
  // pictures decode in the background; say so instead of showing a bare page
  const waits = doc.objects.flatMap((o) => [o.asset, o.matte].filter(Boolean)).map(ready);
  for (const id of new Set(doc.objects.filter((o) => o.type === 'text').map((o) => o.font))) {
    waits.push(loadFont(id).then((ok) => ok || toast(needsNet(id), 5000)));
  }
  if (waits.length) {
    const slow = setTimeout(() => busy('Opening the pictures…'), 250);
    await Promise.all(waits);
    clearTimeout(slow);
    busy(null);
  }
}

async function leaveEditor() {
  if (!doc) return;
  closeSheet();
  await saveNow();
  await saveThumb();
  ed.close();
  doc = null;
}

let saveTimer;
let thumbTimer;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
  clearTimeout(thumbTimer);
  thumbTimer = setTimeout(saveThumb, 1500);
}

async function saveNow() {
  clearTimeout(saveTimer);
  if (!doc) return;
  try {
    await store.projects.put(doc);
  } catch (err) {
    console.error(err);
    toast('Could not save this page. Is the phone out of space?');
  }
}

async function saveThumb() {
  clearTimeout(thumbTimer);
  if (!doc) return;
  const d = doc;
  try {
    const c = await renderPage(d, { scale: 360 / Math.max(d.page.w, d.page.h) });
    const blob = await toBlob(c, d.page.bg === 'none' ? 'image/png' : 'image/jpeg', 0.82);
    release(c);
    await store.thumbs.put(blob, d.id);
  } catch (err) {
    console.error(err);
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveNow();
});

ed.mount($('#board'), $('#stage'), {
  select: () => refresh(),
  doubleTap: (o) => o?.type === 'text' && openSheet('text', { focus: true }),
  change: () => {
    scheduleSave();
    refresh();
  },
});

$('#closeBox').addEventListener('click', () => (location.hash = ''));
$('#zoomBox').addEventListener('click', () => ed.fit());
$('#deselect').addEventListener('click', () => ed.select(null));
$('#emptyAdd').addEventListener('click', () => $('#picker').click());
$('#title').addEventListener('click', async () => {
  const name = prompt('Name this page', doc.name)?.trim();
  if (!name) return;
  doc.name = name;
  $('#title').textContent = name;
  document.title = `${name} · Paste-up`;
  saveNow();
});

// Always there while a layer is selected. The windows about that layer have Done as
// their way out, and need the room to show it.
const ABOUT_LAYER = ['look', 'text', 'font', 'ink', 'order', 'cut', 'clip', 'pick'];
const showDeselect = () => ($('#deselect').hidden = !ed.selected() || ABOUT_LAYER.includes(sheet));

let toolsFor = '';
function toolKey() {
  const o = ed.selected();
  return o ? (o.type === 'text' ? 'text' : 'object') : 'page';
}
function refresh() {
  if (!doc) return;
  const o = ed.selected();
  renderMenubar();
  $('#empty').hidden = doc.objects.length > 0 || Boolean(sheet);
  if (!o && ABOUT_LAYER.includes(sheet)) closeSheet();
  else if (['text', 'font', 'ink'].includes(sheet) && o.type !== 'text') closeSheet();
  else if (['layers', 'order', 'clip', 'cut', 'page', 'look', 'text', 'font', 'ink'].includes(sheet)) renderSheet();
  const key = toolKey();
  if (key !== toolsFor) renderTools(key);
  showDeselect();
}

const TOOLS = {
  page: [
    ['add', 'Add', () => $('#picker').click()],
    ['paste', 'Paste', () => pasteFromClipboard()],
    ['text', 'Text', () => addText()],
    ['page', 'Page', () => openSheet('page')],
    ['layers', 'Layers', () => openSheet('layers')],
  ],
  object: [
    ['look', 'Look', () => openSheet('look')],
    ['flipX', 'Flip ↔', () => ed.flip('x')],
    ['flipY', 'Flip ↕', () => ed.flip('y')],
    ['order', 'Order', () => openSheet('order')],
    ['cut', 'Cut', () => openSheet('cut')],
    ['clip', 'Clip', () => (ed.selected()?.clip ? openSheet('clip') : startPick())],
    ['duplicate', 'Copy', () => ed.duplicate()],
    ['remove', 'Delete', () => ed.remove(), 'danger'],
  ],
};
// a text layer can do all a picture can, and has its words as well
TOOLS.text = [['text', 'Text', () => openSheet('text')], ...TOOLS.object];

function addText() {
  if (!doc) return;
  ed.addText();
  openSheet('text', { focus: true });
}

// Turn the words into a picture, for good apart from Undo.
async function rasterize() {
  if (sheet) closeSheet();
  const page = doc;
  const o = ed.selected();
  if (o?.type !== 'text') return;
  busy('Making a picture of it…');
  try {
    const c = rasterText(o);
    const blob = await toBlob(c);
    release(c);
    const asset = await importBlob(blob, o.name);
    await ready(asset.id);
    if (doc !== page) return;
    ed.toPicture(o.id, asset);
    toast('It is a picture now. Undo brings the words back.');
  } catch (err) {
    console.error(err);
    toast('Could not make a picture of this text.');
  } finally {
    busy(null);
  }
}

function renderTools(key) {
  toolsFor = key;
  $('#tools').innerHTML = TOOLS[key].map(([icon, label, , cls], i) =>
    `<button class="tool ${cls || ''}" type="button" data-i="${i}">${I[icon]}<span>${label}</span></button>`).join('');
}

$('#tools').addEventListener('click', (e) => {
  const b = e.target.closest('[data-i]');
  if (b) TOOLS[toolsFor][b.dataset.i][2]();
});

// ---- adding pictures ----

async function addBlobs(list) {
  if (!doc || !list.length) return;
  busy(list.length > 1 ? `Adding ${list.length} pictures…` : 'Adding the picture…');
  const added = [];
  for (const { blob, name } of list) {
    try {
      added.push(await importBlob(blob, name));
    } catch (err) {
      toast(err.message);
    }
  }
  busy(null);
  if (added.length) ed.addObjects(added);
}

$('#picker').addEventListener('change', (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  addBlobs(files.map((f) => ({ blob: f, name: f.name })));
});

async function pasteFromClipboard() {
  if (!navigator.clipboard?.read) {
    toast('This browser cannot paste pictures here. Use Add instead.');
    return;
  }
  try {
    const blobs = [];
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find((t) => t.startsWith('image/'));
      if (type) blobs.push({ blob: await item.getType(type), name: 'Pasted picture' });
    }
    if (blobs.length) addBlobs(blobs);
    else toast('There is no picture on the clipboard.');
  } catch (err) {
    if (err.name !== 'NotAllowedError') console.error(err);
    toast('There is no picture on the clipboard.');
  }
}

document.addEventListener('paste', (e) => {
  if (!doc) return;
  const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
  if (!files.length) return;
  e.preventDefault();
  addBlobs(files.map((f) => ({ blob: f, name: f.name === 'image.png' ? 'Pasted picture' : f.name })));
});

$('#board').addEventListener('dragover', (e) => e.preventDefault());
$('#board').addEventListener('drop', (e) => {
  e.preventDefault();
  const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'));
  addBlobs(files.map((f) => ({ blob: f, name: f.name })));
});

// ---- windows over the palette ----

// Balloon help: it steps aside once a finger is on the board, and comes back
// only when it has something new to say.
let hintText = null;
function hint(text) {
  if (text === hintText) return;
  hintText = text;
  const h = $('#hint');
  h.hidden = !text;
  h.textContent = text || '';
}
$('#stage').addEventListener('pointerdown', () => ($('#hint').hidden = true));

function openSheet(name, { focus = false } = {}) {
  if (sheet === 'cut' || sheet === 'pick') ed.setTool(null);
  if (name === 'cut' && ed.selected()?.type === 'text' && cut.shape === 'subject') cut.shape = 'rect';
  sheet = name;
  hint(null);
  if (name === 'cut') {
    cut.points = 0;
    ed.setTool(cutTool({
      shape: cut.shape,
      mode: cut.mode,
      onPoints: (n) => {
        cut.points = n;
        renderSheet();
      },
      onSubject: cutSubject,
      onActive: () => sheet === 'cut' && renderSheet(),
    }));
  }
  if (name === 'export') out.file = null;
  $('#tools').hidden = true;
  $('#sheet').hidden = false;
  $('#empty').hidden = true;
  showDeselect();
  renderSheet();
  const box = $('#textBox');
  if (focus && box) {
    box.focus();
    box.select();
  }
}

function closeSheet() {
  if (!sheet) return;
  if (sheet === 'text') ed.settleText();
  sheet = null;
  ed.setTool(null);
  hint(null);
  $('#sheet').hidden = true;
  $('#tools').hidden = false;
  if (out.url) URL.revokeObjectURL(out.url);
  out.url = null;
  if (doc) {
    $('#empty').hidden = doc.objects.length > 0;
    renderTools(toolKey());
    showDeselect();
  }
}

const done = (label = 'Done') => `<button class="btn default" type="button" data-done>${label}</button>`;

// "Blend: (•) Normal ( ) Multiply ( ) Screen", as in an old dialog box
const group = (label, body, radios = true) =>
  `<div class="group" ${radios ? `role="radiogroup" aria-label="${label}"` : ''}><span class="cap">${label}</span><div class="${radios ? 'radios' : 'row'}">${body}</div></div>`;
// One setting of a layer's look: a caption and a row of buttons, one of them down.
const pick = (label, o, key, list, on = o[key] || null) =>
  `<div class="group" role="radiogroup" aria-label="${label}"><span class="cap">${label}</span><div class="row seg">${list.map((x) =>
    `<button class="btn ${on === x.id ? 'on' : ''}" type="button" role="radio" aria-checked="${on === x.id}" data-look="${key}" data-v="${x.id || ''}">${x.label}</button>`).join('')}</div></div>`;

// The sliders: what they set, and how the value reads. The first three are captioned
// like the rows of buttons and rest at 0; the others belong to the row above them.
const adjust = (key, label) => ({
  label, ...ADJUST_RANGE, own: true, value: (o) => o[key] || 0, text: (v) => (v > 0 ? `+${v}` : `${v}`.replace('-', '−')), aria: label,
});
const SLIDERS = {
  bright: adjust('bright', 'Brightness'),
  contrast: adjust('contrast', 'Contrast'),
  sat: adjust('sat', 'Saturation'),
  edgeW: { label: 'Width', ...EDGE_RANGE, value: (o) => edgeOf(o).pt, text: (v) => `${v} pt`, aria: 'Edge width in points' },
  shadowA: { label: 'Angle', min: 0, max: 355, step: 5, value: (o) => shadowOf(o).angle, text: (v) => `${v}°`, aria: 'Where the light comes from, in degrees' },
};

// A square of paper with its shadow, falling away from the light at deg.
function shadowPicture(deg) {
  const a = (deg * Math.PI) / 180;
  const dx = Math.round(-Math.cos(a) * 4);
  const dy = Math.round(Math.sin(a) * 4);
  return `<svg viewBox="0 0 24 24" aria-hidden="true" shape-rendering="crispEdges"><rect x="${5 + dx}" y="${5 + dy}" width="14" height="14" fill="currentColor" opacity="0.45"/><rect x="5.5" y="5.5" width="13" height="13" style="fill:var(--paper)" stroke="currentColor"/></svg>`;
}

function slider(o, key, off = false) {
  const d = SLIDERS[key];
  const v = off ? 0 : d.value(o);
  return `<div class="group ${off ? 'off' : ''}"><span class="cap">${d.own ? d.label : ''}</span><div class="slide">
    ${d.own ? '' : `<span>${d.label}</span>`}
    <input type="range" min="${d.min}" max="${d.max}" step="${d.step}" value="${v}" data-range="${key}" aria-label="${d.aria}" ${off ? 'disabled' : ''}>
    <output>${d.text(v)}</output>${key === 'shadowA' ? `<span class="sun">${shadowPicture(v)}</span>` : ''}
  </div></div>`;
}

// While a slider moves the page follows; on release it is one step in the history.
function slide(input, live) {
  const key = input.dataset.range;
  const v = Number(input.value);
  const row = input.closest('.slide');
  row.querySelector('output').textContent = SLIDERS[key].text(v);
  const sun = row.querySelector('.sun');
  if (sun) sun.innerHTML = shadowPicture(v);
  const o = ed.selected();
  // an edge from before the sliders becomes the same kind of edge with this width
  ed.setLook({ [key]: SLIDERS[key].own ? v || null : v, ...(key === 'edgeW' ? { edge: edgeOf(o)?.id } : {}) }, { live });
}
const swatches = (list, key, on, what) => list.map((x) =>
  `<button class="swatch ${x.color ? '' : 'none'} ${on === x.id ? 'on' : ''}" type="button" data-${key}="${x.id}" title="${x.label}" aria-label="${x.label} ${what}" style="${x.color ? `background:${x.color}` : ''}"></button>`).join('');

// Look comes in two halves, so that the window stays short enough to
// see the page while a slider moves.
const LOOK_TABS = [['colour', 'Colour'], ['edges', 'Edges']];
let lookTab = 'colour';

function blendNote(o) {
  if (o.blend === 'multiply') return 'White lets through what is under it.';
  if (o.blend === 'screen') return 'Black lets through what is under it.';
  if (o.tone === 'contrast') return 'Brightness sets how much turns black.';
  return '';
}

function edgeNote(o) {
  if (o.shadow) return 'The angle is where the light comes from.';
  if (edgeOf(o)?.torn) return 'Torn out, with a paper margin.';
  if (o.edge) return 'Cut out with a paper margin.';
  return '';
}

const ALIGN = { left: 'Left', center: 'Middle', right: 'Right' };
let textFor = null; // the text layer the Text window was drawn for

const needsNet = (id) => `${FONTS[id].label} needs a connection the first time.`;

// A typeface's name in its own letters. The ones to be fetched are drawn as outlines,
// so that the list can show them all without fetching any.
function inFace(id) {
  const f = FONTS[id];
  const s = SAMPLES[id];
  return s ? `<svg class="sample" viewBox="0 -92 ${s[0]} 124" style="width:${(s[0] / 124).toFixed(3)}em" role="img" aria-label="${f.label}"><path d="${s[1]}" fill="currentColor"/></svg>`
    : `<span style="font-family:${esc(f.family)}">${f.label}</span>`;
}

// The typefaces, by kind, as in a Font menu.
function fontList(o) {
  let group = '';
  return `<div class="fonts" role="listbox" aria-label="Typefaces">${Object.entries(FONTS).filter(([id]) => onOffer(id) || id === o.font).map(([id, f]) => {
    const head = f.group === group ? '' : `<p class="head">${f.group}</p>`;
    group = f.group;
    return `${head}<button type="button" role="option" data-font="${id}">${inFace(id)}</button>`;
  }).join('')}</div>`;
}

let wanted = null; // the typeface on its way
function markFonts(o) {
  for (const b of document.querySelectorAll('#sheet [data-font]')) {
    b.classList.toggle('on', b.dataset.font === o.font);
    b.classList.toggle('coming', b.dataset.font === wanted);
    b.setAttribute('aria-selected', b.dataset.font === o.font);
  }
}

async function pickFont(id) {
  const o = ed.selected();
  wanted = id;
  markFonts(o);
  const ok = await loadFont(id);
  if (wanted !== id) return; // another one was picked in the meantime
  wanted = null;
  if (!ok) toast(needsNet(id));
  const now = ed.selected();
  if (now?.id !== o.id || now.type !== 'text') return;
  if (ok) ed.setText({ font: id });
  markFonts(now);
}

// The Ink window: a colour wheel, a column for how light the colour is, a row of greys.
const WHEEL = 50; // pixels across, each 4 CSS px
let place = null; // where on the wheel we are: { hue, ring, level }

const chip = (what) => `<button type="button" data-${what}></button>`;
const inkWindow = () => `
  <div class="inks">
    <canvas class="wheel" tabindex="0" role="img" aria-label="Colour wheel. The arrow keys move over it."></canvas>
    <div class="levels" role="group" aria-label="Brightness">${Array.from({ length: BRIGHTNESSES }, (_, i) => chip(`level="${i}"`)).join('')}</div>
    <div class="greys" role="group" aria-label="Greys">${GREYS.map((g) => chip(`grey="${g}"`)).join('')}</div>
  </div>
  <div class="foot"><button class="btn default" type="button" data-sheet="text">Done</button></div>`;

function markInk(o) {
  const color = inkColor(o.ink);
  // greys that aren't on the wheel, and inks from the row, open at the nearest place
  if (!place || colorAt(place) !== color) place = placeOf(color, place?.level);
  const s = $('#sheet');
  drawWheel(s.querySelector('.wheel'), WHEEL, { level: place.level, on: color, rim: getComputedStyle(s).getPropertyValue('--ink').trim() });
  for (const b of s.querySelectorAll('.inks button')) {
    const c = b.dataset.grey || colorAt({ ...place, level: Number(b.dataset.level) });
    b.style.background = c;
    b.classList.toggle('on', c === color);
    b.classList.toggle('dark', parseInt(c.slice(3, 5), 16) < 110);
    b.setAttribute('aria-label', c);
    b.setAttribute('aria-pressed', c === color);
  }
}

function setInk(color, live = false) {
  ed.setText({ ink: color }, { live });
  if (live) markInk(ed.selected());
}

// The ink under a finger that came down in `part` of the window.
function inkUnder(part, e) {
  if (part.matches('.wheel')) {
    const b = part.getBoundingClientRect();
    const r = (b.width / 2) * (1 - 2 / WHEEL); // without the rim
    place = { ...place, ...cellAt((e.clientX - b.left - b.width / 2) / r, (e.clientY - b.top - b.height / 2) / r) };
    return colorAt(place);
  }
  const b = part.getBoundingClientRect();
  const n = part.children.length;
  const along = part.matches('.levels') ? (e.clientY - b.top) / b.height : (e.clientX - b.left) / b.width;
  const d = part.children[Math.min(n - 1, Math.max(0, Math.floor(along * n)))].dataset;
  if (d.level) place = { ...place, level: Number(d.level) };
  return d.grey || colorAt(place);
}

// A small wheel to open the window with; its middle is the ink, if it came from there.
function wheelButton(o) {
  const own = o.ink?.[0] === '#';
  const c = document.createElement('canvas');
  drawWheel(c, 16, { rim: 'transparent', hub: own ? o.ink : null });
  return `<button class="swatch more ${own ? 'on' : ''}" type="button" data-wheel title="Any colour" aria-label="Any colour, on a wheel" style="background-image:url(${c.toDataURL()})"></button>`;
}

function textControls(o) {
  return `
    <div class="group"><span class="cap">Font</span><button class="popup" type="button" data-fonts aria-haspopup="listbox" aria-label="Font: ${(FONTS[o.font] || FONTS.grotesk).label}">${inFace(FONTS[o.font] ? o.font : 'grotesk')}</button></div>
    ${group('Ink', swatches(INKS, 'ink', o.ink, 'ink') + wheelButton(o), false)}
    ${group('Strip', swatches(STRIPS, 'strip', o.strip, 'strip of paper'), false)}
    <div class="row" role="group" aria-label="Alignment and weight">${Object.entries(ALIGN).map(([k, v]) =>
      `<button class="btn ${o.align === k ? 'on' : ''}" type="button" data-align="${k}" aria-pressed="${o.align === k}">${v}</button>`).join('')}
      <button class="btn bold ${o.bold && !FONTS[o.font]?.one ? 'on' : ''}" type="button" data-bold aria-pressed="${Boolean(o.bold)}" ${FONTS[o.font]?.one ? 'disabled title="This typeface has one weight"' : ''}>Bold</button></div>
    <div class="foot split"><button class="btn" type="button" data-raster title="Turn the words into a picture">Rasterize</button>${done()}</div>`;
}

function renderSheet() {
  const s = $('#sheet');
  const o = ed.selected();
  // the row of shapes keeps its place when the window is drawn again
  const scrolled = s.dataset.tint === sheet ? s.querySelector('.row.scroll')?.scrollLeft || 0 : 0;
  s.dataset.tint = sheet;
  if (sheet === 'order') {
    const n = doc.objects.length;
    const i = doc.objects.indexOf(o);
    s.innerHTML = windowHtml('Order', `
      <div class="row">
        <button class="btn" type="button" data-order="front" ${i === n - 1 ? 'disabled' : ''}>To the front</button>
        <button class="btn" type="button" data-order="forward" ${i === n - 1 ? 'disabled' : ''}>Forward</button>
        <button class="btn" type="button" data-order="backward" ${i === 0 ? 'disabled' : ''}>Backward</button>
        <button class="btn" type="button" data-order="back" ${i === 0 ? 'disabled' : ''}>To the back</button>
      </div>
      <div class="foot split"><p class="note">${i === n - 1 ? 'On top of everything.' : i === 0 ? 'Under everything.' : `${plural(n - 1 - i, 'picture')} on top of it.`}</p>${done()}</div>`);
  } else if (sheet === 'cut') {
    const tool = ed.E.tool;
    const ac = tool && tool.active >= 0 ? o.cuts[tool.active] : null;
    const adjusting = cut.shape === 'adjust';
    // drawing, the buttons say what the next shape does; adjusting, what the chosen cut does
    const mode = adjusting ? ac?.mode : cut.mode;
    const cutsLeft = o.cuts.length || o.matte;
    s.innerHTML = windowHtml('Cut', `
      <div class="row scroll">${Object.entries(SHAPES).filter(([k]) => k !== 'subject' || o.type !== 'text').map(([k, v]) =>
        `<button class="btn ${cut.shape === k ? 'on' : ''}" type="button" data-shape="${k}">${k === 'subject' ? I.subject : k === 'adjust' ? I.arrow : ''}${v.label}</button>`).join('')}</div>
      <div class="radios" role="radiogroup" aria-label="${adjusting ? 'What this cut does' : 'What to cut'}">
        ${radio(mode === 'keep', 'Keep inside', 'data-mode="keep"', !mode)}
        ${radio(mode === 'remove', 'Cut away', 'data-mode="remove"', !mode)}
      </div>
      ${cut.shape === 'poly' ? `<div class="row">
        <button class="btn" type="button" data-close ${cut.points < 3 ? 'disabled' : ''}>Close the shape</button>
        <button class="link" type="button" data-reset ${cut.points ? '' : 'disabled'}>Start over</button></div>` : ''}
      <div class="foot split">${ac ? '<button class="btn danger" type="button" data-uncut-one>Delete this cut</button>'
        : cutsLeft ? '<button class="btn danger" type="button" data-uncut>Remove all cuts</button>' : '<span></span>'}${done()}</div>`);
    if (tool) Object.assign(tool, { shape: cut.shape, mode: cut.mode });
    hint(tool?.hint?.() || SHAPES[cut.shape].hint[cut.mode]);
    const row = s.querySelector('.row.scroll');
    const on = row.querySelector('.on');
    row.scrollLeft = scrolled;
    if (on && (on.offsetLeft < row.scrollLeft || on.offsetLeft + on.offsetWidth > row.scrollLeft + row.clientWidth)) {
      row.scrollLeft = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
    }
  } else if (sheet === 'look') {
    const blend = pick('Blend', o, 'blend', BLENDS);
    const edges = `${pick('Edge', o, 'edge', EDGES, edgeOf(o)?.id || null)}
      ${edgeOf(o) ? slider(o, 'edgeW') : ''}
      ${pick('Shadow', o, 'shadow', SHADOWS)}
      ${shadowOf(o) ? slider(o, 'shadowA') : ''}`;
    const foot = (left) => `<div class="foot split">${left}${done()}</div>`;
    const slid = o.bright || o.contrast || o.sat;
    s.innerHTML = windowHtml('Look', `
      <div class="tabs" role="tablist">${LOOK_TABS.map(([id, label]) =>
    `<button type="button" role="tab" aria-selected="${lookTab === id}" class="${lookTab === id ? 'on' : ''}" data-tab="${id}">${label}</button>`).join('')}</div>
      ${lookTab === 'colour' ? `<div class="wide-caps">
        ${pick('Tone', o, 'tone', TONES)}
        ${slider(o, 'bright')}${slider(o, 'contrast')}${slider(o, 'sat', Boolean(o.tone))}
        ${blend}</div>${foot(slid ? '<button class="link" type="button" data-unslide>Reset sliders</button>' : `<p class="note">${blendNote(o)}</p>`)}`
    : `${edges}${foot(`<p class="note">${edgeNote(o)}</p>`)}`}`);
  } else if (sheet === 'text') {
    // the words stay put while the rest is drawn again, so typing is never interrupted
    const box = s.querySelector('#textBox');
    if (box && textFor === o.id) {
      if (document.activeElement !== box && box.value !== o.text) box.value = o.text;
      s.querySelector('.text-controls').innerHTML = textControls(o);
    } else {
      textFor = o.id;
      s.innerHTML = windowHtml('Text', `
        <textarea id="textBox" class="words" rows="2" aria-label="The text" autocomplete="off" autocapitalize="sentences" spellcheck="false">${esc(o.text)}</textarea>
        <div class="text-controls">${textControls(o)}</div>`);
    }
  } else if (sheet === 'font') {
    // the list stays put, so that it keeps its place while one after the other is tried
    if (!s.querySelector('.fonts')) {
      s.innerHTML = windowHtml('Font', `${fontList(o)}<div class="foot"><button class="btn default" type="button" data-sheet="text">Done</button></div>`);
      markFonts(o);
      s.querySelector('.fonts .on')?.scrollIntoView({ block: 'center' });
    } else markFonts(o);
  } else if (sheet === 'ink') {
    if (!s.querySelector('.inks')) {
      place = null;
      s.innerHTML = windowHtml('Ink', inkWindow());
    }
    markInk(o);
  } else if (sheet === 'pick') {
    s.innerHTML = windowHtml('Clip to…', `<p class="note">Tap the picture to clip this one to.</p><div class="foot">${done('Cancel')}</div>`);
    hint('Tap the picture to clip this one to.');
  } else if (sheet === 'clip') {
    const t = o.clip && byId(doc, o.clip.to);
    if (!t) {
      closeSheet();
      return;
    }
    s.innerHTML = windowHtml('Clip', `
      <p class="note">“${esc(o.name)}” shows only ${o.clip.invert ? 'outside' : 'inside'} “${esc(t.name)}”.</p>
      <div class="radios" role="radiogroup" aria-label="Where it shows">
        ${radio(!o.clip.invert, 'Inside it', 'data-inv="0"')}
        ${radio(o.clip.invert, 'Outside it', 'data-inv="1"')}
      </div>
      ${check(!t.hidden, `Show “${esc(t.name)}”`, 'data-target-eye')}
      <div class="foot split"><div class="row"><button class="btn danger" type="button" data-release>Release</button><button class="btn" type="button" data-repick>Clip to another</button></div>${done()}</div>`);
  } else if (sheet === 'page') {
    loadFont('vt323'); // for `sized`
    s.innerHTML = windowHtml('Page', `
      <div class="sizes">${Object.entries(PAGES).map(([k, p]) =>
        `<button class="btn size ${doc.page.size === k ? 'on' : ''}" type="button" data-size="${k}">${miniPage(p.w, p.h, 30)}${sized(p.label)}</button>`).join('')}
        <button class="btn own ${doc.page.size === 'custom' ? 'on' : ''}" type="button" data-own>${doc.page.size === 'custom' ? sized(`Custom: ${doc.page.w} × ${doc.page.h} pixels`) : 'Custom size…'}</button></div>
      <div class="row">${BACKGROUNDS.map((b) =>
        `<button class="swatch ${b.color ? '' : 'none'} ${doc.page.bg === b.id ? 'on' : ''}" type="button" data-bg="${b.id}" title="${b.label}" aria-label="${b.label} paper" style="${b.color ? `background:${b.color}` : ''}"></button>`).join('')}</div>
      <div class="foot split"><p class="note">${esc(BACKGROUNDS.find((b) => b.id === doc.page.bg)?.label || '')} paper</p>${done()}</div>`);
  } else if (sheet === 'layers') {
    const rows = [...doc.objects].reverse();
    // a locked layer stays put, so it doesn't count among those that move together
    const moving = rows.filter((q) => q.link && !q.locked).length;
    const linked = rows.filter((q) => q.link).length;
    const locked = rows.filter((q) => q.locked).length;
    // one click on All: if some are locked, unlock them all, else lock them all;
    // the same for linked; if some are hidden, show them all, else hide them all
    const hidden = rows.filter((q) => q.hidden).length;
    const head = `<div class="layers-head">
      <span class="count">${plural(rows.length, 'layer')}</span>
      <button class="all" type="button" data-lock-all="${locked ? 0 : 1}" aria-label="${locked ? 'Unlock all layers' : 'Lock all layers'}" title="${locked ? 'Unlock all' : 'Lock all'}">All</button>
      <button class="all" type="button" data-link-all="${linked ? 0 : 1}" aria-label="${linked ? 'Unlink all layers' : 'Link all layers'}" title="${linked ? 'Unlink all' : 'Link all'}">All</button>
      <button class="all" type="button" data-show-all="${hidden ? 1 : 0}" aria-label="${hidden ? 'Show all layers' : 'Hide all layers'}" title="${hidden ? 'Show all' : 'Hide all'}">All</button>
    </div>`;
    s.innerHTML = windowHtml('Layers', `${rows.length ? `<div class="list">${head}<ul class="layers">${rows.map((q) => {
      const t = q.clip && byId(doc, q.clip.to);
      const blend = q.blend && BLENDS.find((b) => b.id === q.blend)?.label;
      const what = [t ? `Clipped to ${esc(t.name)}` : q.cuts.length || q.matte ? 'Cut' : q.hidden ? 'Hidden' : '', blend]
        .filter(Boolean).join(', ');
      return `<li class="layer ${q.id === ed.E.sel ? 'on' : ''} ${q.hidden ? 'hidden-obj' : ''}" data-id="${q.id}">
        <span class="grip" aria-label="Drag to reorder">${I.grip}</span>
        ${q.type === 'text' ? `<span class="thumb text">${I.text}</span>` : `<img alt="" src="${tex(q.asset)?.img.src || ''}">`}
        <span class="label" data-pick><b>${esc(q.name)}</b>${what ? `<small>${what}</small>` : ''}</span>
        <button class="lock ${q.locked ? 'on' : ''}" type="button" data-lock aria-pressed="${Boolean(q.locked)}" aria-label="Lock ${esc(q.name)}">${q.locked ? I.lock : I.unlock}</button>
        <button class="chain ${q.link ? 'on' : ''}" type="button" data-link aria-pressed="${Boolean(q.link)}" aria-label="Link ${esc(q.name)}">${q.link ? I.link : I.unlink}</button>
        <button class="eye" type="button" data-eye aria-label="${q.hidden ? 'Show' : 'Hide'} ${esc(q.name)}">${q.hidden ? I.eyeOff : I.eye}</button>
      </li>`;
    }).join('')}</ul></div>` : '<p class="note">No pictures on this page yet.</p>'}
      <div class="foot split"><p class="note">${moving === 1 && linked === 1 ? 'Link one more to move them as one.'
        : moving > 1 ? `${plural(moving, 'layer')} move, scale and turn as one.`
          : locked ? 'Touches go through a locked layer.' : rows.length > 1 ? 'Linked layers move, scale and turn as one.' : ''}</p>${done()}</div>`);
  } else if (sheet === 'export') {
    const { w, h } = doc.page;
    const px = `${Math.round(w * out.scale)} × ${Math.round(h * out.scale)} pixels`;
    s.innerHTML = windowHtml('Save as picture', `
      <div class="radios" role="radiogroup" aria-label="Format">
        ${radio(out.format === 'png', 'PNG', 'data-format="png"')}${radio(out.format === 'jpeg', 'JPEG', 'data-format="jpeg"')}
      </div>
      <div class="radios" role="radiogroup" aria-label="Size">
        ${radio(out.scale === 1, 'Full size', 'data-scale="1"')}${radio(out.scale === 0.5, 'Half', 'data-scale="0.5"')}
      </div>
      <p class="note">${px}${out.scale === 1 && doc.page.size !== 'story' ? ', 300 dpi for print' : ''}.${doc.page.bg === 'none' && out.format === 'jpeg' ? ' JPEG has no transparency, so the paper turns white.' : ''}</p>
      ${out.file ? `<div class="result"><img alt="The finished page" src="${out.url}"><div class="row"><button class="link" type="button" data-download>Download</button><button class="btn default" type="button" data-share>Save…</button></div></div>`
      : `<div class="foot"><button class="btn default" type="button" data-make>Make the picture</button></div>`}`);
  }
}

$('#sheet').addEventListener('click', async (e) => {
  const t = e.target.closest('button');
  if (!t || t.disabled) return;
  const d = t.dataset;
  const o = ed.selected();
  if ('done' in d) closeSheet();
  // a new kind of edge starts at its own width
  else if (d.look) ed.setLook({ [d.look]: d.v || null, ...(d.look === 'edge' ? { edgeW: null } : {}) });
  else if (d.tab) {
    lookTab = d.tab;
    renderSheet();
  } else if ('unslide' in d) ed.setLook({ bright: null, contrast: null, sat: null });
  else if ('fonts' in d) openSheet('font');
  else if ('wheel' in d) openSheet('ink');
  else if (d.sheet) openSheet(d.sheet);
  else if (d.font) pickFont(d.font);
  else if (d.ink) ed.setText({ ink: d.ink });
  else if ((d.grey || d.level) && e.detail) return; // a finger has already set it; the rest is for keys
  else if (d.grey) setInk(d.grey);
  else if (d.level) setInk(colorAt((place = { ...place, level: Number(d.level) })));
  else if (d.strip) ed.setText({ strip: d.strip });
  else if (d.align) ed.setText({ align: d.align });
  else if ('raster' in d) rasterize();
  else if ('bold' in d) ed.setText({ bold: !o.bold });
  else if (d.order) ed.order(d.order);
  else if (d.shape) {
    cut.shape = d.shape;
    ed.E.tool?.reset();
    renderSheet();
  } else if (d.mode) {
    if (cut.shape === 'adjust') ed.E.tool?.setActiveMode(d.mode);
    else cut.mode = d.mode;
    renderSheet();
  } else if ('uncutOne' in d) ed.E.tool?.removeActive();
  else if ('uncut' in d) ed.clearCuts();
  else if ('close' in d) ed.E.tool?.close();
  else if ('reset' in d) ed.E.tool?.reset();
  else if (d.inv) ed.setClip(o.clip.to, d.inv === '1');
  else if ('release' in d) {
    ed.releaseClip();
    closeSheet();
  } else if ('targetEye' in d) {
    const target = byId(doc, o.clip.to);
    ed.setHidden(target.id, !target.hidden);
  } else if ('repick' in d) startPick();
  else if (d.size) ed.setPage(d.size);
  else if ('own' in d) {
    const now = doc.page.size === 'custom' ? { w: doc.page.w, h: doc.page.h } : lastOwn();
    sizeDialog(now, 'Change the page', (own) => ed.setPage('custom', own));
  }
  else if (d.bg) ed.setBackground(d.bg);
  else if ('lock' in d) {
    const id = t.closest('[data-id]').dataset.id;
    ed.setLocked(id, !byId(doc, id).locked);
  } else if (d.lockAll) ed.lockAll(d.lockAll === '1');
  else if ('link' in d) {
    const id = t.closest('[data-id]').dataset.id;
    ed.setLink(id, !byId(doc, id).link);
  } else if (d.linkAll) ed.linkAll(d.linkAll === '1');
  else if (d.showAll) ed.showAll(d.showAll === '1');
  else if ('eye' in d) {
    const id = t.closest('[data-id]').dataset.id;
    ed.setHidden(id, !byId(doc, id).hidden);
  } else if (d.format) {
    out.format = d.format;
    out.file = null;
    renderSheet();
  } else if (d.scale) {
    out.scale = Number(d.scale);
    out.file = null;
    renderSheet();
  } else if ('make' in d) makePicture();
  else if ('share' in d) deliver(out.file);
  else if ('download' in d) download(out.file);
});

// typing and sliding go straight onto the page
$('#sheet').addEventListener('input', (e) => {
  if (e.target.id === 'textBox') ed.setText({ text: e.target.value }, { typing: true });
  else if (e.target.dataset.range) slide(e.target, true);
});
$('#sheet').addEventListener('change', (e) => {
  if (e.target.id === 'textBox') ed.settleText();
  else if (e.target.dataset.range) slide(e.target, false);
});
// over the wheel, the brightnesses and the greys the words follow the finger; letting
// go is one step in the history
$('#sheet').addEventListener('pointerdown', (e) => {
  const part = e.target.closest('.wheel, .levels, .greys');
  if (!part || e.button) return;
  e.preventDefault();
  part.setPointerCapture(e.pointerId);
  ed.settleText();
  let color = inkUnder(part, e);
  setInk(color, true);
  const move = (m) => {
    if (m.pointerId !== e.pointerId) return;
    const c = inkUnder(part, m);
    if (c !== color) setInk((color = c), true);
  };
  const end = (m) => {
    if (m.pointerId !== e.pointerId) return;
    part.removeEventListener('pointermove', move);
    part.removeEventListener('pointerup', end);
    part.removeEventListener('pointercancel', end);
    setInk(color);
  };
  part.addEventListener('pointermove', move);
  part.addEventListener('pointerup', end);
  part.addEventListener('pointercancel', end);
});
$('#sheet').addEventListener('keydown', (e) => {
  if (!e.target.matches('.wheel')) return;
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
  if (!step) return;
  e.preventDefault();
  e.stopPropagation(); // they nudge the layer elsewhere
  place = { ...place, hue: (place.hue + step[0] + 16) % 16, ring: Math.min(3, Math.max(step[0] ? 1 : 0, place.ring + step[1])) };
  setInk(colorAt(place));
});
// a touch on the board puts the keyboard away, so the page can be seen
$('#stage').addEventListener('pointerdown', () => {
  if (document.activeElement?.id === 'textBox') document.activeElement.blur();
});

// tapping a layer's name selects it
$('#sheet').addEventListener('click', (e) => {
  const pick = e.target.closest('[data-pick]');
  if (pick) ed.select(pick.closest('[data-id]').dataset.id);
});

// Tap or loop on the picture: the model finds the thing, which becomes the matte.
let finding = false;
async function cutSubject(pts) {
  const o = ed.selected();
  const t = o && tex(o.asset);
  if (!t || finding) return;
  finding = true;
  busy(isLoaded() ? 'Finding it…' : 'Loading the cut-out tool. The first time takes a while: about 45 MB.');
  try {
    const found = await findSubject(t.img, pts);
    busy('Cutting…');
    const previous = o.matte ? tex(o.matte)?.img : null;
    const id = await newMatte(found, previous, t.img.naturalWidth, t.img.naturalHeight, cut.mode);
    if (!id) toast(cut.mode === 'keep' ? 'Nothing found there. Tap the middle of it.' : 'That would cut away everything.');
    else if (ed.selected() === o) ed.setMatte(id);
  } catch (err) {
    console.error(err);
    toast(navigator.onLine ? 'The cut-out tool could not start on this device.' : 'The cut-out tool needs a connection the first time.');
  }
  finding = false;
  busy(null);
}

function startPick() {
  if (doc.objects.filter((q) => !q.hidden).length < 2) {
    toast('Add another picture to clip this one to.');
    return;
  }
  openSheet('pick');
  ed.setTool(pickTool((target) => {
    ed.setTool(null);
    ed.setClip(target.id);
    openSheet('clip');
  }, () => toast('Tap another picture.')));
}

async function makePicture() {
  busy('Making the picture…');
  try {
    const type = out.format === 'png' ? 'image/png' : 'image/jpeg';
    const c = await renderPage(doc, { scale: out.scale, originals: true, opaque: out.format === 'jpeg' });
    const blob = await toBlob(c, type, 0.92);
    release(c);
    out.file = new File([blob], `${slug(doc.name)}.${out.format === 'png' ? 'png' : 'jpg'}`, { type });
    if (out.url) URL.revokeObjectURL(out.url);
    out.url = URL.createObjectURL(blob);
  } catch (err) {
    console.error(err);
    toast('Could not make the picture. Try half size.');
  }
  busy(null);
  renderSheet();
}

// Dragging a layer by its grip.
$('#sheet').addEventListener('pointerdown', (e) => {
  const grip = e.target.closest('.grip');
  if (!grip) return;
  e.preventDefault();
  const li = grip.closest('.layer');
  const rows = [...li.parentElement.children];
  const from = rows.indexOf(li);
  const step = li.getBoundingClientRect().height;
  const y0 = e.clientY;
  li.classList.add('lifted');
  grip.setPointerCapture(e.pointerId);
  const moveRow = (ev) => {
    li.style.transform = `translateY(${ev.clientY - y0}px)`;
  };
  const drop = (ev) => {
    grip.removeEventListener('pointermove', moveRow);
    grip.removeEventListener('pointerup', drop);
    grip.removeEventListener('pointercancel', drop);
    li.classList.remove('lifted');
    li.style.transform = '';
    const to = Math.max(0, Math.min(rows.length - 1, from + Math.round((ev.clientY - y0) / step)));
    const n = doc.objects.length;
    // the list shows the top first; the stack counts from the bottom
    if (to !== from) ed.moveLayer(n - 1 - from, n - 1 - to);
  };
  grip.addEventListener('pointermove', moveRow);
  grip.addEventListener('pointerup', drop);
  grip.addEventListener('pointercancel', drop);
});

// ---- keyboard, for a Mac or an iPad with keys ----

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && openMenu >= 0) {
    showMenu(-1);
    return;
  }
  if (!doc || $('#editor').hidden || $('#dialog').open || e.target.closest?.('input, textarea')) return;
  const mod = e.metaKey || e.ctrlKey;
  const k = e.key.toLowerCase();
  const arrows = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
  if (mod && k === 'z') {
    e.preventDefault();
    if (e.shiftKey) ed.redo();
    else ed.undo();
  } else if (mod && k === 'd') {
    e.preventDefault();
    ed.duplicate();
  } else if ((k === 'backspace' || k === 'delete') && ed.selected() && !sheet) {
    e.preventDefault();
    ed.remove();
  } else if (k === 'escape') {
    if (sheet) closeSheet();
    else ed.select(null);
  } else if (arrows[k] && ed.selected()) {
    e.preventDefault();
    const n = e.shiftKey ? 10 : 1;
    ed.nudge(arrows[k][0] * n, arrows[k][1] * n);
  }
});

// ---- start ----

function route() {
  showMenu(-1);
  const m = location.hash.match(/^#\/p\/([\w-]+)/);
  if (m) openProject(m[1]);
  else showProjects();
}

window.addEventListener('hashchange', route);
store.persist();
renderMenubar();
route();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('No offline mode:', err));
}

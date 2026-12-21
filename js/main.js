// The screens: the list of pages, and the editor's bars and sheets.
import { I } from './icons.js';
import * as store from './store.js';
import { importBlob, toBlob, release, tex, ready } from './images.js';
import * as ed from './editor.js';
import { cutTool, pickTool, SHAPES } from './cut.js';
import { newProject, PAGES, BACKGROUNDS, byId } from './doc.js';
import { renderPage } from './render.js';
import { findSubject, newMatte, isLoaded } from './subject.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const slug = (s) => String(s || 'page').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'page';
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

let doc = null; // the page being edited
let sheet = null; // the open sheet
const cut = { shape: 'free', mode: 'keep', points: 0 };
const out = { format: 'png', scale: 1, file: null, url: null };

// ---- small things ------------------------------------------------------------

let toastTimer;
function toast(msg, ms = 2800) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}

function busy(msg) {
  $('#busy').hidden = !msg;
  $('#busy span').textContent = msg || '';
}

function when(t) {
  const d = new Date(t);
  const today = new Date().toDateString() === d.toDateString();
  return today
    ? `Today, ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
    : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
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

// ---- the page list -------------------------------------------------------------

const thumbUrls = [];

function miniPage(w, h, max = 40) {
  const k = max / Math.max(w, h);
  return `<i style="width:${Math.round(w * k)}px;height:${Math.round(h * k)}px"></i>`;
}

async function showProjects() {
  await leaveEditor();
  $('#editor').hidden = true;
  $('#projects').hidden = false;
  document.title = 'Paste-up';
  const list = (await store.projects.all()).sort((a, b) => b.updated - a.updated);
  thumbUrls.splice(0).forEach((u) => URL.revokeObjectURL(u));
  $('#pageGrid').innerHTML =
    `<div class="card new"><button id="newPage" class="sheetlet" type="button" style="aspect-ratio:1748/2480">${I.plus}<span>New page</span></button></div>` +
    list.map((p) => `
      <div class="card">
        <button class="sheetlet" type="button" data-open="${p.id}" style="aspect-ratio:${p.page.w}/${p.page.h}" aria-label="Open ${esc(p.name)}"><img alt="" hidden></button>
        <div class="meta">
          <div><div class="name">${esc(p.name)}</div><div class="date">${when(p.updated)}</div></div>
          <button class="more" type="button" data-more="${p.id}" aria-label="More for ${esc(p.name)}">${I.more}</button>
        </div>
      </div>`).join('');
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

function dialog(html, onClick) {
  const d = $('#dialog');
  d.innerHTML = html;
  d.onclick = (e) => {
    if (e.target === d) d.close();
    else onClick(e, d);
  };
  d.showModal();
  return d;
}

function newPageDialog() {
  dialog(`<h2>New page</h2><div class="sizes">${Object.entries(PAGES).map(([k, p]) =>
    `<button class="size" type="button" data-size="${k}">${miniPage(p.w, p.h)}${esc(p.label)}${p.note ? `<small>${esc(p.note)}</small>` : ''}</button>`).join('')}</div>`,
  async (e, d) => {
    const b = e.target.closest('[data-size]');
    if (!b) return;
    d.close();
    const p = newProject(b.dataset.size);
    await store.projects.put(p);
    location.hash = `#/p/${p.id}`;
  });
}

async function pageMenu(id) {
  const p = await store.projects.get(id);
  if (!p) return;
  dialog(`<h2>${esc(p.name)}</h2><div class="stack">
      <button type="button" data-act="rename">Rename</button>
      <button type="button" data-act="duplicate">Duplicate</button>
      <button type="button" data-act="file">Save as a file</button>
      <button type="button" data-act="delete" class="danger">Delete</button>
    </div>`,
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
      d.querySelector('.stack').innerHTML = '<p class="note">Packing the page and its pictures…</p>';
      const file = await packProject(p);
      d.querySelector('.stack').innerHTML = `<p class="note">${esc(file.name)}, ${(file.size / 1e6).toFixed(1)} MB. Keep it somewhere safe, like Files or iCloud Drive; Open a saved page brings it back.</p>
        <button type="button" data-act="share">Save or share the file</button>
        <button type="button" data-act="download">Download it</button>`;
      d.file = file;
    } else if (act === 'share') deliver(d.file);
    else if (act === 'download') download(d.file);
    else if (act === 'delete') {
      if (!confirm(`Delete “${p.name}”? This cannot be undone.`)) return;
      d.close();
      await store.projects.remove(p.id);
      await store.thumbs.remove(p.id);
      await store.collectGarbage();
      showProjects();
    }
  });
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
    ids.add(o.asset);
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

$('#openFile').addEventListener('click', () => $('#filePicker').click());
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
  $('#projects').hidden = true;
  $('#editor').hidden = false;
  $('#title').textContent = p.name;
  document.title = `${p.name} · Paste-up`;
  closeSheet();
  ed.open(doc);
  refresh();
  // pictures decode in the background; say so instead of showing a bare page
  const waits = doc.objects.flatMap((o) => [o.asset, o.matte].filter(Boolean)).map(ready);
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
  change: () => {
    scheduleSave();
    refresh();
  },
});

$('#back').innerHTML = I.back;
$('#undo').innerHTML = I.undo;
$('#redo').innerHTML = I.redo;
$('#layersBtn').innerHTML = I.layers;
$('#exportBtn').innerHTML = I.share;
$('#back').addEventListener('click', () => (location.hash = ''));
$('#undo').addEventListener('click', () => ed.undo());
$('#redo').addEventListener('click', () => ed.redo());
$('#layersBtn').addEventListener('click', () => (sheet === 'layers' ? closeSheet() : openSheet('layers')));
$('#exportBtn').addEventListener('click', () => openSheet('export'));
$('#emptyAdd').addEventListener('click', () => $('#picker').click());
$('#title').addEventListener('click', async () => {
  const name = prompt('Name this page', doc.name)?.trim();
  if (!name) return;
  doc.name = name;
  $('#title').textContent = name;
  document.title = `${name} · Paste-up`;
  saveNow();
});

let toolsFor = '';
function refresh() {
  if (!doc) return;
  const o = ed.selected();
  $('#undo').disabled = !ed.history.canUndo();
  $('#redo').disabled = !ed.history.canRedo();
  $('#empty').hidden = doc.objects.length > 0 || Boolean(sheet);
  if (!o && ['order', 'cut', 'clip', 'pick'].includes(sheet)) closeSheet();
  else if (['layers', 'order', 'clip', 'cut', 'page'].includes(sheet)) renderSheet();
  const key = o ? 'object' : 'page';
  if (key !== toolsFor) renderTools(key);
}

const TOOLS = {
  page: [
    ['add', 'Add', () => $('#picker').click()],
    ['paste', 'Paste', () => pasteFromClipboard()],
    ['page', 'Page', () => openSheet('page')],
    ['layers', 'Layers', () => openSheet('layers')],
  ],
  object: [
    ['flipX', 'Flip ↔', () => ed.flip('x')],
    ['flipY', 'Flip ↕', () => ed.flip('y')],
    ['order', 'Order', () => openSheet('order')],
    ['cut', 'Cut', () => openSheet('cut')],
    ['clip', 'Clip', () => (ed.selected()?.clip ? openSheet('clip') : startPick())],
    ['duplicate', 'Duplicate', () => ed.duplicate()],
    ['remove', 'Delete', () => ed.remove(), 'danger'],
  ],
};

function renderTools(key) {
  toolsFor = key;
  const nav = $('#tools');
  nav.innerHTML = TOOLS[key].map(([icon, label, , cls], i) =>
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

// ---- sheets ----

function hint(text, cls = '') {
  const h = $('#hint');
  h.hidden = !text;
  h.textContent = text || '';
  h.className = `hint ${cls}`;
}

function openSheet(name) {
  if (sheet === 'cut' || sheet === 'pick') ed.setTool(null);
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
    }));
  }
  if (name === 'export') {
    out.file = null;
  }
  $('#tools').hidden = true;
  $('#sheet').hidden = false;
  $('#empty').hidden = true;
  renderSheet();
}

function closeSheet() {
  if (!sheet) return;
  sheet = null;
  ed.setTool(null);
  hint(null);
  $('#sheet').hidden = true;
  $('#tools').hidden = false;
  if (out.url) URL.revokeObjectURL(out.url);
  out.url = null;
  if (doc) {
    $('#empty').hidden = doc.objects.length > 0;
    renderTools(ed.selected() ? 'object' : 'page');
  }
}

const head = (title, done = 'Done') => `<div class="sheet-head"><h2>${title}</h2><button class="primary" type="button" data-done>${done}</button></div>`;

function renderSheet() {
  const s = $('#sheet');
  const o = ed.selected();
  s.className = `sheet ${sheet === 'cut' ? 'cutting' : ''}`;
  if (sheet === 'order') {
    const n = doc.objects.length;
    const i = doc.objects.indexOf(o);
    s.innerHTML = `${head('Order')}
      <div class="row">
        <button class="chip" type="button" data-order="front" ${i === n - 1 ? 'disabled' : ''}>To the front</button>
        <button class="chip" type="button" data-order="forward" ${i === n - 1 ? 'disabled' : ''}>Forward</button>
        <button class="chip" type="button" data-order="backward" ${i === 0 ? 'disabled' : ''}>Backward</button>
        <button class="chip" type="button" data-order="back" ${i === 0 ? 'disabled' : ''}>To the back</button>
      </div>
      <p class="note">${i === n - 1 ? 'On top of everything.' : i === 0 ? 'Under everything.' : `${plural(n - 1 - i, 'picture')} on top of it.`}</p>`;
  } else if (sheet === 'cut') {
    const tool = ed.E.tool;
    const cutsLeft = o.cuts.length || o.matte;
    s.innerHTML = `${head('Cut')}
      <div class="row scroll">${Object.entries(SHAPES).map(([k, v]) =>
        `<button class="chip ${cut.shape === k ? 'on' : ''}" type="button" data-shape="${k}">${v.label}</button>`).join('')}</div>
      <div class="row split">
        <div class="seg" role="group" aria-label="What to cut">
          <button type="button" data-mode="keep" class="${cut.mode === 'keep' ? 'on' : ''}">Keep inside</button>
          <button type="button" data-mode="remove" class="${cut.mode === 'remove' ? 'on' : ''}">Cut away</button>
        </div>
        ${cutsLeft ? '<button class="link danger" type="button" data-uncut>Remove all cuts</button>' : ''}
      </div>
      ${cut.shape === 'poly' && cut.points ? `<div class="row">
        <button class="quiet" type="button" data-close ${cut.points < 3 ? 'disabled' : ''}>Close the shape</button>
        <button class="link" type="button" data-reset>Start over</button></div>` : ''}`;
    if (tool) Object.assign(tool, { shape: cut.shape, mode: cut.mode });
    hint(SHAPES[cut.shape].hint[cut.mode], 'cutting');
  } else if (sheet === 'pick') {
    s.innerHTML = head('Clip to…', 'Cancel');
    hint('Tap the picture to clip this one to.');
  } else if (sheet === 'clip') {
    const t = o.clip && byId(doc, o.clip.to);
    if (!t) {
      closeSheet();
      return;
    }
    s.innerHTML = `${head('Clip')}
      <p class="note">“${esc(o.name)}” shows only ${o.clip.invert ? 'outside' : 'inside'} “${esc(t.name)}”.</p>
      <div class="row split">
        <div class="seg" role="group" aria-label="Where it shows">
          <button type="button" data-inv="0" class="${o.clip.invert ? '' : 'on'}">Inside it</button>
          <button type="button" data-inv="1" class="${o.clip.invert ? 'on' : ''}">Outside it</button>
        </div>
        <button class="link danger" type="button" data-release>Release</button>
      </div>
      <div class="row">
        <button class="chip" type="button" data-target-eye>${t.hidden ? I.eyeOff : I.eye}${t.hidden ? 'Show' : 'Hide'} “${esc(t.name)}”</button>
        <button class="chip" type="button" data-repick>Clip to another</button>
      </div>`;
  } else if (sheet === 'page') {
    s.innerHTML = `${head('Page')}
      <div class="sheet-body">
        <div class="sizes">${Object.entries(PAGES).map(([k, p]) =>
          `<button class="size ${doc.page.size === k ? 'on' : ''}" type="button" data-size="${k}">${miniPage(p.w, p.h, 30)}${esc(p.label)}</button>`).join('')}</div>
        <div class="row">${BACKGROUNDS.map((b) =>
          `<button class="swatch ${b.color ? '' : 'none'} ${doc.page.bg === b.id ? 'on' : ''}" type="button" data-bg="${b.id}" title="${b.label}" aria-label="${b.label} paper" style="${b.color ? `background:${b.color}` : ''}"></button>`).join('')}
          <span class="note">${esc(BACKGROUNDS.find((b) => b.id === doc.page.bg)?.label || '')} paper</span></div>
      </div>`;
  } else if (sheet === 'layers') {
    const rows = [...doc.objects].reverse();
    s.innerHTML = `${head('Layers')}<div class="sheet-body">${rows.length ? `<ul class="layers">${rows.map((q) => {
      const t = q.clip && byId(doc, q.clip.to);
      const what = t ? `Clipped to ${esc(t.name)}` : q.cuts.length || q.matte ? 'Cut' : q.hidden ? 'Hidden' : '';
      return `<li class="layer ${q.id === ed.E.sel ? 'on' : ''} ${q.hidden ? 'hidden-obj' : ''}" data-id="${q.id}">
        <span class="grip" aria-label="Drag to reorder">${I.grip}</span>
        <img alt="" src="${tex(q.asset)?.img.src || ''}">
        <span class="label" data-pick><b>${esc(q.name)}</b>${what ? `<small>${what}</small>` : ''}</span>
        <button class="icon" type="button" data-eye aria-label="${q.hidden ? 'Show' : 'Hide'} ${esc(q.name)}">${q.hidden ? I.eyeOff : I.eye}</button>
      </li>`;
    }).join('')}</ul>` : '<p class="note">No pictures on this page yet.</p>'}</div>`;
  } else if (sheet === 'export') {
    const { w, h } = doc.page;
    const px = `${Math.round(w * out.scale)} × ${Math.round(h * out.scale)} pixels`;
    s.innerHTML = `${head('Save as picture')}
      <div class="row">
        <div class="seg" role="group" aria-label="Format">
          <button type="button" data-format="png" class="${out.format === 'png' ? 'on' : ''}">PNG</button>
          <button type="button" data-format="jpeg" class="${out.format === 'jpeg' ? 'on' : ''}">JPEG</button>
        </div>
        <div class="seg" role="group" aria-label="Size">
          <button type="button" data-scale="1" class="${out.scale === 1 ? 'on' : ''}">Full size</button>
          <button type="button" data-scale="0.5" class="${out.scale === 0.5 ? 'on' : ''}">Half</button>
        </div>
      </div>
      <p class="note">${px}${out.scale === 1 && doc.page.size !== 'story' ? ', 300 dpi for print' : ''}.${doc.page.bg === 'none' && out.format === 'jpeg' ? ' JPEG has no transparency, so the paper turns white.' : ''}</p>
      ${out.file ? `<div class="result"><img alt="The finished page" src="${out.url}">
        <div class="row"><button class="primary" type="button" data-share>Save or share</button><button class="link" type="button" data-download>Download</button></div></div>`
      : '<div class="row"><button class="primary" type="button" data-make>Make the picture</button></div>'}`;
  }
}

$('#sheet').addEventListener('click', async (e) => {
  const t = e.target.closest('button');
  if (!t || t.disabled) return;
  const d = t.dataset;
  const o = ed.selected();
  if ('done' in d) closeSheet();
  else if (d.order) ed.order(d.order);
  else if (d.shape) {
    cut.shape = d.shape;
    ed.E.tool?.reset();
    renderSheet();
  } else if (d.mode) {
    cut.mode = d.mode;
    renderSheet();
  } else if ('uncut' in d) ed.clearCuts();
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
  else if (d.bg) ed.setBackground(d.bg);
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
  const step = li.getBoundingClientRect().height + 4;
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
  const m = location.hash.match(/^#\/p\/([\w-]+)/);
  if (m) openProject(m[1]);
  else showProjects();
}

window.addEventListener('hashchange', route);
store.persist();
route();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('No offline mode:', err));
}

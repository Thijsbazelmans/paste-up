// Undo and redo: snapshots of the page and its objects. Pictures are referenced
// by id, so a snapshot is small.
let past = [];
let future = [];
let current = '';
const LIMIT = 100;

const snap = (doc) => JSON.stringify({ page: doc.page, objects: doc.objects });

export function reset(doc) {
  past = [];
  future = [];
  current = snap(doc);
}

// Record the document as it is now. Returns false when nothing changed.
export function commit(doc) {
  const now = snap(doc);
  if (now === current) return false;
  past.push(current);
  if (past.length > LIMIT) past.shift();
  current = now;
  future = [];
  return true;
}

function restore(doc, s) {
  const { page, objects } = JSON.parse(s);
  doc.page = page;
  doc.objects = objects;
}

export function undo(doc) {
  if (!past.length) return false;
  future.push(current);
  current = past.pop();
  restore(doc, current);
  return true;
}

export function redo(doc) {
  if (!future.length) return false;
  past.push(current);
  current = future.pop();
  restore(doc, current);
  return true;
}

export const canUndo = () => past.length > 0;
export const canRedo = () => future.length > 0;

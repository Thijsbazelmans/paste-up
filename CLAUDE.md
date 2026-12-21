# Paste-up

Collage editor for the phone, a static web app. Owner's notes for Claude.

- **No build, no dependencies.** Plain ES modules in `js/`, `app.css`, `index.html`.
  Keep it that way unless a feature truly needs a library; load such a library
  lazily from a CDN only where it is used (see the subject cut-out).
- **Published by GitHub Pages from `main`** (https://thijsbazelmans.github.io/paste-up/).
  Every push to `main` is live within a minute. Commit and push only when asked.
- **All paths relative** (`./`, `js/…`): the site lives under `/paste-up/`.
- **New files the app needs offline go in `SHELL` in `sw.js`**, and bump `CACHE`
  when the list changes.
- Dev server: `node serve.mjs` (port 4334); `paste-up` in `~/Developer/art/.claude/launch.json`.
- Separate from the Collage desk (`~/Developer/collage`); no link between them yet.

## Shape of the code

| file | does |
|---|---|
| `js/main.js` | screens, toolbar, sheets, import, export, saving |
| `js/editor.js` | view, selection, gestures, every change to the document, undo |
| `js/doc.js` | document model and geometry (page ↔ object ↔ 0..1 picture coordinates) |
| `js/render.js` | drawing: cuts are canvas clips, a clip to an object is a composite |
| `js/cut.js` | the cutting and picking tools |
| `js/subject.js` | Subject cut-out: MediaPipe Interactive Segmenter (MagicTouch, Apache 2.0), pinned `@mediapipe/tasks-vision@1.5.0` from jsDelivr, model from Hugging Face; the result is stored as a matte asset |
| `js/images.js` | import, decoding, alpha maps for hit tests, matte textures |
| `js/store.js` | IndexedDB: projects, assets (original + ≤2048 px working copy), thumbs |

Non-destructive: an object keeps `cuts` (polygons in 0..1 picture space, `keep` or
`remove`, applied in order), `matte` (an alpha image asset) and `clip`
(`{to, invert}`). The picture asset itself is never changed. Export draws from the
originals when the working copy is too small for the output size.

Tested in the browser pane at phone size; iOS specifics to keep in mind: canvas
memory is limited (shrink canvases to 1×1 after use, `release()`), `navigator.share`
needs a fresh tap (hence the two-step export), and pinch-zoom of the page is blocked
via `gesturestart`.

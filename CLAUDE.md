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
| `js/main.js` | screens, menu bar, tool palette, windows (sheets), import, export, saving |
| `js/editor.js` | view, selection, gestures, every change to the document, undo; draws the page on `#stage` and the selection and tools on an overlay canvas |
| `js/doc.js` | document model and geometry (page ↔ object ↔ 0..1 picture coordinates) |
| `js/render.js` | drawing: cuts are canvas clips, a clip to an object is a composite |
| `js/cut.js` | the cutting, adjusting and picking tools; the geometry of cut frames |
| `js/subject.js` | Subject cut-out: MediaPipe Interactive Segmenter (MagicTouch, Apache 2.0), pinned `@mediapipe/tasks-vision@1.5.0` from jsDelivr, model from Hugging Face; the result is stored as a matte asset |
| `js/images.js` | import, decoding, alpha maps for hit tests, matte textures |
| `js/theme.js` | colour schemes (Lagoon, 1-bit, Platinum, Night): CSS variables, desktop patterns, pixel button frames as SVG `border-image`s |
| `js/icons.js` | 16 × 16 pixel icons, drawn from ASCII bitmaps |
| `js/store.js` | IndexedDB: projects, assets (original + ≤2048 px working copy), thumbs |

## The look

An old Mac application: menu bar, windows with striped title bars, pixel buttons
(9-slice `border-image`s made per scheme in `theme.js`), Balloon Help for hints and
messages, a patterned desktop. One old screen pixel is 2 CSS px (`PX`). Type is
Pixelify Sans (SIL OFL, `fonts/`, licence in `fonts/OFL.txt`). Off the page, pictures
are dithered into the desktop pattern; the selection is marching ants (still when
reduced motion is on). No Apple logo, Apple fonts or other Apple marks.

Non-destructive: an object keeps `cuts` (polygons in 0..1 picture space; what shows
is the union of the `keep` shapes, or everything when there are none, minus every
`remove` shape; `shape` and, for rect/ellipse/free, a `frame` of three corners that
adjusting works through), `matte` (an alpha image asset) and `clip`
(`{to, invert}`). The picture asset itself is never changed. Export draws from the
originals when the working copy is too small for the output size.

Rulers and grid (View menu) are drawn on the overlay canvas only, in inches at
300 dpi, and remembered in localStorage (`paste-up-guides`), not in the page.

Tested in the browser pane at phone size; iOS specifics to keep in mind: canvas
memory is limited (shrink canvases to 1×1 after use, `release()`), `navigator.share`
needs a fresh tap (hence the two-step export), and pinch-zoom of the page is blocked
via `gesturestart`.

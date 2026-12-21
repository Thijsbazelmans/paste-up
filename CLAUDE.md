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
| `js/render.js` | drawing: a layer's look (blend, then shadow, paper edge and picture), a clip to an object is a composite; export at full size |
| `js/clips.js` | cuts as canvas clip paths (shared by drawing and edges) |
| `js/effects.js` | tone (grey lookup tables, high contrast stretched per picture) and edges (paper margin by dilation, torn margin from a distance field plus noise, shadow by blur) |
| `js/text.js` | text layers: faces, inks, strips; layout at 100 units to the em; drawn at the size shown |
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

A layer's look is optional keys, left out when plain: `tone` (`bw`, `contrast`),
`blend` (`multiply`, `screen`), `edge` (`clean`, `torn`; pages from before the sliders
may still say `thin` or `thick`, read by `edgeOf` as clean at 3 and 6.5 pt), `edgeW`
(points), `shadow` (`close`, `soft`), `shadowA` (degrees, where the light comes from,
Photoshop's convention; default 120). Edge widths and shadow offsets are on the page,
so they stay the same when a layer is scaled; the torn pattern is seeded by the layer id and laid out in its own
units, so it stays put when zoomed or saved. Edge canvases are cached per layer and
not worked out again while a finger is down or while cutting.

`link: true` puts a layer in the page's one linked set: every gesture (move, scale,
turn, pinch) and nudge applies the same transform to all of them, around the grabbed
layer's pivot (`grab`/`apply` in `editor.js`). Flips, cuts, looks and order stay per
layer; a copy is not linked.

A text layer is `{type: 'text', text, font, bold, ink, strip, align}` with no `asset`;
`w`/`h` are its layout at 100 units to the em (`layoutText` after every change) and `s`
scales it like a picture. Hit tests use its whole box. Anything that walks `o.asset`
must skip text layers.

Rulers and grid (View menu) are drawn on the overlay canvas only, in inches at
300 dpi, and remembered in localStorage (`paste-up-guides`), not in the page.

Tested in the browser pane at phone size; iOS specifics to keep in mind: canvas
memory is limited (shrink canvases to 1×1 after use, `release()`), `navigator.share`
needs a fresh tap (hence the two-step export), and pinch-zoom of the page is blocked
via `gesturestart`.

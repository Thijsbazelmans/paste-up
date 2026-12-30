# Paste-up

A small collage editor for the phone: put pictures and words on a page, move,
scale, turn, flip and layer them, cut them out with shapes or by hand, clip one
picture into another, and give a layer the look of paper: black and white, blended,
with a paper edge or a torn one and a shadow. Then save the page as a picture.

It is a web app you add to the Home Screen. Everything runs and stays on the
device: no account, no server, no uploads.

**Open it:** https://thijsbazelmans.github.io/paste-up/

## On the iPhone

1. Open the link in Safari.
2. Share button, then **Add to Home Screen**.
3. Open Paste-up from its icon: full screen, and it works offline.

Pictures come in with **Add** (photo library, camera or Files) or **Paste**.
Tip: in Photos, touch and hold the subject of a photo, choose **Copy**, then
**Paste** in Paste-up: the subject arrives already cut out.

## Using it

| | |
|---|---|
| Select | tap a picture. With a big one selected, tapping something on top of it selects that instead |
| Deselect | the **Deselect** button at the bottom right of the board, there whenever a layer is selected; or tap an empty spot |
| Move | drag it |
| Scale and turn | pinch and twist with two fingers, or the corner handles and the knob on top |
| Zoom the page | pinch on an empty part of the board; double-tap the board to fit the page |
| Flip | Flip ↔ and Flip ↕ mirror across the page. Linked layers flip together, as one piece |
| Order | Order, or drag rows in Layers (top of the list is on top) |
| Link | the chain on a row in Layers. Linked layers move, scale, turn and flip as one: grab any of them and the rest follow (they show a dashed outline and a chain tag). Everything else (cuts, look, order) stays per layer |
| Lock | the padlock on a row in Layers. Touches go through a locked layer to what is under it, and it can't be moved, scaled or turned, also not along with linked layers. For a large background, say. Tap its name in Layers to select it anyway (it shows a padlock instead of handles): cuts, looks and the other buttons still work. A copy starts unlocked |
| All | the three **All** buttons at the top of Layers, over the padlocks, the chains and the eyes. If some layers are locked, All unlocks them all; click again to lock every layer. The same for the chains. If some are hidden, All shows them all; click again to hide every layer |
| Cut out the subject | **Subject** in Cut: tap the thing you want (or draw loosely around it) and a small model on the phone finds its outline. The first time it downloads about 45 MB; after that it works offline |
| Cut | Freehand, rectangle, ellipse or polygon; **Keep inside** or **Cut away**. Everything inside a keep shape shows (draw three boxes and you get three windows, apart or overlapping), and everything inside a cut-away shape goes. The cut-away part shows as a ghost while cutting. **Remove all cuts** brings the whole picture back |
| Adjust a cut | right after drawing it, or tap it with **Adjust**: drag a corner to resize, the knob to turn, the middle to move. A polygon's points can be dragged; drag a small square to add a point, tap a point twice to remove it. With **Adjust**, the radio buttons switch the chosen cut between keeping and cutting away, and **Delete this cut** takes it off |
| Page only | the View menu: shows just what is on the page, without the faded parts of pictures that hang off it. While cutting, the whole picture shows |
| Rulers and grid | the View menu: inch rulers to 1/32 inch, and a grid every 1, 1/2, 1/4, 1/8, 1/16 or 1/32 inch. The grid is never in the saved picture |
| Clip | the picture shows only inside (or outside) another one, like a clipping mask in Photoshop. Hide the shape to use it as a stencil only. Text works as a shape too: clip a picture to words and it shows through the letters |
| Look | per layer, in two tabs. *Colour*: **Tone** is colour, black and white, or photocopy (hard black and white). **Brightness**, **Contrast** and **Saturation** are sliders, 0 is the picture as it is, and **Reset sliders** puts all three back. Brightness leaves pure black and pure white alone; in a photocopy it sets how much turns black. **Blend**: Multiply makes white see-through, Screen makes black see-through, so a black and white picture can lie over others like a print. *Edges*: **Edge** is a clean paper margin (cut with scissors) or a torn one, with a width slider in points (0.5 to 12 pt; 1 pt is about a third of a millimetre). **Shadow** is close (just lifted) or soft, with an angle slider for where the light comes from (as in Photoshop: 120° is the top left, so the shadow falls down and to the right). A blended layer with an edge blends as one piece of paper |
| Text | **Text** (with nothing selected) adds words; type, then pick a typeface, ink, a strip of paper behind each line, alignment and bold. Double-tap words on the page to change them. Everything you can do to a picture works on words too, while they stay words |
| Fonts | **Font** in the Text window opens a list of 30 typefaces, each in its own letters; tap one after the other to try them on the page. 18 are on the iPhone or in the app already. The other 12 (Six Caps, Rubik Mono One, Alfa Slab One, Abril Fatface, Shrikhand, Special Elite, VT323, Rye, Stardos Stencil, Bangers, Monoton, UnifrakturCook) are fetched the first time you pick them, 17 to 65 KB each, and work offline after that. On a device without a typeface another one stands in: Rasterize the words before sending a page on |
| Ink | five inks at hand in the Text window, and a small wheel that opens **Ink**: a colour wheel in the 256 colours of an 8-bit screen. Drag over it and the words follow; the column beside it makes the colour lighter or darker, and the strip below has 16 greys |
| Rasterize | in the Text window (and the Edit menu): turns the words into a picture layer. It keeps its place, size, cuts, look and links, but the words can no longer be typed in; Undo brings them back |
| Undo | the arrows at the top |
| Save | the share button at the top: PNG or JPEG, full size (300 dpi) or half |

Nothing is ever cut from the picture itself: cuts and clips are kept separately,
so they can always be changed or removed.

Pages save themselves on the device. Storage in a browser is not a backup:
**Save as a file** (the ⋯ on a page) packs a page and its pictures into one
`.pasteup` file; **Open a saved page** brings it back, also on another device.

## Page sizes

A5 portrait (the zine page) and landscape, A4, 4 × 5, 1 × 1 and a 9:16 story, at 300 dpi.
**Custom size…** takes any width and height, in pixels or in inches at 300 dpi, from half
an inch to 11 × 17 inches (A3 fits too). It remembers the last one. The **Page** button
changes the size of a page you are working on; the pictures stay around its middle.
Paper: white, newsprint, kraft, black or transparent.

## Working on it

No build step and no dependencies: plain HTML, CSS and JavaScript modules.

```
node serve.mjs          # http://localhost:4334
node serve.mjs --lan    # also on your Wi-Fi, to try it on a phone (no offline mode over plain http)
```

GitHub Pages serves the `main` branch as it is; a push is a release. The service
worker (`sw.js`) fetches the app's files network first, so a phone picks up a new
version the next time it opens the app online.

## Typefaces

Pixelify Sans (`fonts/OFL.txt`) and the ones in `fonts/more` (`fonts/more/LICENSES.txt`)
are open fonts from Google Fonts, under the SIL Open Font License or, for Special
Elite, the Apache License 2.0. The rest are the device's own; none of those are in here.

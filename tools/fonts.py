"""Makes the typefaces that Paste-up downloads when they are picked.

    pip install fonttools brotli
    python tools/fonts.py <folder with .ttf files from github.com/google/fonts>

Writes fonts/more/<name>.woff2 (the complete font, only compressed: several of these
licences reserve the font's name for unchanged copies, so don't subset them) and
js/samples.js (each font's name as an outline, for the list of typefaces, so that the
list needs none of the fonts). To add one: put it in FACES here and in FONTS in
js/text.js, and its licence in fonts/more/LICENSES.txt.
"""
import json
import pathlib
import sys

from fontTools.pens.basePen import BasePen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.ttLib.woff2 import compress

FACES = {
    'sixcaps': ('SixCaps', 'Six Caps'),
    'rubikmono': ('RubikMonoOne-Regular', 'Rubik Mono One'),
    'alfaslab': ('AlfaSlabOne-Regular', 'Alfa Slab One'),
    'abril': ('AbrilFatface-Regular', 'Abril Fatface'),
    'shrikhand': ('Shrikhand-Regular', 'Shrikhand'),
    'elite': ('SpecialElite-Regular', 'Special Elite'),
    'vt323': ('VT323-Regular', 'VT323'),
    'rye': ('Rye-Regular', 'Rye'),
    'stencil': ('StardosStencil-Bold', 'Stardos Stencil'),
    'bangers': ('Bangers-Regular', 'Bangers'),
    'monoton': ('Monoton-Regular', 'Monoton'),
    'fraktur': ('UnifrakturCook-Bold', 'UnifrakturCook'),
}
EM = 100


class Outline(BasePen):
    """An SVG path in whole units, relative, to keep it short."""

    def __init__(self, glyphs):
        super().__init__(glyphs)
        self.out = []
        self.at = (0, 0)

    def rel(self, *pts):
        x, y = self.at
        pts = [(round(px), round(py)) for px, py in pts]
        self.at = pts[-1]
        return ' '.join(f'{px - x} {py - y}' for px, py in pts).replace(' -', '-')

    def _moveTo(self, p):
        self.at = (0, 0)
        self.out.append('M' + self.rel(p))
        self.start = self.at

    def _lineTo(self, p):
        self.out.append('l' + self.rel(p))

    def _curveToOne(self, a, b, c):
        self.out.append('c' + self.rel(a, b, c))

    def _qCurveToOne(self, a, b):
        self.out.append('q' + self.rel(a, b))

    def _closePath(self):
        self.out.append('z')
        self.at = self.start


def sample(font, name):
    glyphs, cmap = font.getGlyphSet(), font.getBestCmap()
    k = EM / font['head'].unitsPerEm
    x, pen = 0, Outline(glyphs)
    for ch in name:
        g = glyphs[cmap[ord(ch)]]
        g.draw(TransformPen(pen, (k, 0, 0, -k, x, 0)))
        x += g.width * k
    return [round(x), ''.join(s for s in pen.out if s not in ('l0 0', 'q0 0 0 0'))]


root = pathlib.Path(__file__).resolve().parent.parent
found = {p.stem: p for p in pathlib.Path(sys.argv[1]).rglob('*.ttf')}
samples = {}
for key, (stem, name) in FACES.items():
    compress(str(found[stem]), str(root / 'fonts/more' / f'{stem}.woff2'))
    samples[key] = sample(TTFont(found[stem]), name)
lines = ',\n'.join(f"  {k}: [{w}, '{d}']" for k, (w, d) in samples.items())
(root / 'js/samples.js').write_text(
    '// Made by tools/fonts.py: the names of the downloaded typefaces as outlines, 100 units\n'
    f'// to the em, with the baseline at 0. [width, path]\nexport const SAMPLES = {{\n{lines},\n}};\n')
print({k: len(d) for k, (w, d) in samples.items()})

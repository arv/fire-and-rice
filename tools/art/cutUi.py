"""
Cuts what the interface wears out of the pack's textures (docs/rebuild/hud.md)
into one file of packed pixels, synty/ui/ui.bin: no picture to open, like the
art a build carries. Committed like synty/built, in the private repo only
(docs/rebuild/asset-licence.md). src/ui/uiArt.ts reads it.

    python3 tools/art/cutUi.py [synty folder]

The file is zlib over: a 4-byte little-endian length, that many bytes of JSON
(`[{"name", "width", "height"}, ...]`), then each picture's RGBA pixels in
that order.
"""
import json
import struct
import sys
import zlib
from pathlib import Path

import numpy as np
from PIL import Image

home = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('synty')
textures = home / 'glb/textures'


def cut(name, box=None, size=None):
    image = Image.open(textures / name).convert('RGBA')
    if box:
        image = image.crop(box)
    return image.resize(size, Image.LANCZOS) if size else image


# `--paper` in src/ui/theme.css: the sheet is that colour, and the texture
# gives only its creases.
PAPER = (236, 223, 194)
# How far under it a crease may go, in each channel. Deeper, and the palest
# inks on paper are under 4.5:1 there (src/ui/uiArt.test.ts measures it).
DEEPEST = 6


def paper(texture):
    creases = np.asarray(texture.convert('RGB'), float)
    creases -= creases.mean((0, 1))
    sheet = np.clip(PAPER + np.maximum(creases, -DEEPEST), 0, 255)
    return Image.fromarray(np.rint(sheet).astype(np.uint8)).convert('RGBA')


PICTURES = {
    # Crumpled washi, clear of the darker rim the texture has: paper.
    'washi': paper(cut('T_Paper_Window_01.png', (110, 110, 914, 914), (256, 256))),
    # One coffer of the ceiling, a rosette in its frame: it tiles.
    'coffer': cut('T_Ceiling_01.png', (0, 0, 410, 410), (96, 96)),
    # The four seats' family crests, cream on clear, 2 x 2 (cutCrests.py).
    'crests': cut('Serf_Crests_01.png', size=(256, 256)),
    # A sliding door's painting, maple and iris: a mission's orders.
    'fusuma': cut('T_Paper_Door_04.png', size=(448, 448)),
}

head = json.dumps(
    [{'name': n, 'width': p.width, 'height': p.height} for n, p in PICTURES.items()]
).encode()
body = struct.pack('<I', len(head)) + head + b''.join(p.tobytes() for p in PICTURES.values())
target = home / 'ui/ui.bin'
target.parent.mkdir(exist_ok=True)
target.write_bytes(zlib.compress(body, 9))
print(f'{target}: {len(body)} bytes of pixels in {target.stat().st_size}')

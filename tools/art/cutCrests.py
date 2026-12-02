"""
Cuts four of the pack's family crests out of its texture atlas into one 2 x 2
sheet of cream on clear (1024 px, 512 px a cell), for the owners' banners:
seat 0 the ring of four lozenges, 1 the three-comma tomoe, 2 the star in a
ring, 3 the four holes in a reel. Output: synty/glb/textures/Serf_Crests_01.png
in the private art folder (`SERF_ART_DIR` moves it), never anywhere else.

    python3 tools/art/cutCrests.py [art folder]
"""
import sys
from pathlib import Path

from PIL import Image

root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('synty/glb')
atlas = Image.open(root / 'textures/T_PolygonSamuraiEmpire_01_A.png').convert('RGB')
assert atlas.size == (4096, 4096), atlas.size

# Square crops round each crest's ring, in the atlas's pixels: x, y, side.
CROPS = [
    (188, 1480, 400),  # four lozenges in a ring
    (3117, 1497, 180),  # tomoe
    (3388, 1763, 180),  # star in a ring
    (3843, 1860, 180),  # four holes in a reel
]
sheet = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))
for i, (x, y, side) in enumerate(CROPS):
    cell = atlas.crop((x, y, x + side, y + side)).resize((512, 512), Image.LANCZOS)
    pixels = cell.load()
    out = Image.new('RGBA', (512, 512))
    o = out.load()
    for py in range(512):
        for px in range(512):
            r, g, b = pixels[px, py]
            # Cream is light and navy is dark: the red channel tells them apart.
            a = max(0, min(255, (r - 120) * 5))
            o[px, py] = (r, g, b, a) if a else (r, g, b, 0)
    sheet.paste(out, ((i % 2) * 512, (i // 2) * 512))
target = root / 'textures/Serf_Crests_01.png'
sheet.save(target)
print('wrote', target)

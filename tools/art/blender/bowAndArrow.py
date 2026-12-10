"""
The watchtower's longbow (yumi) and its arrow (ya), modelled in Blender: the
Synty pack has neither. Run with Blender's Python module (pip install bpy)
or headless Blender, from the repository's root:

    python tools/art/blender/bowAndArrow.py

It writes tools/art/models/yumi.glb (the bow, and its string as a mesh of its
own) and tools/art/models/ya.glb. Both are
low-poly like the pack, coloured by vertex (one colour to a face) so that the
game bakes them as it bakes the cast net (tools/art/lib/castNet.ts).

Metres, glTF's axes as the game reads them: +y up, +z ahead.
- The yumi is strung and braced. Its pivot is the grip, a third of the way up
  from the lower tip, as a yumi is held; the stave bends out towards +z, the
  way the archer looks, with the tips curving back towards him and turned a
  little forward again at the very ends. The string is behind, on his side.
- The ya points to +z with its pivot at the nock, its head 0.95 m ahead.
"""

import math
import os

import bpy  # first: it brings bmesh with it
import bmesh  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'models')

# The stave: metres from the grip to each tip, and how far the string draws
# the tips back behind the grip.
ABOVE = 1.32
BELOW = 0.66
BRACE = 0.2
# Where the arrow is nocked on the string, over the top of the grip.
NOCK_Y = 0.09
# Its section, side to side and front to back, at the grip and at the tips.
WIDE = (0.03, 0.017)
DEEP = (0.026, 0.014)

LACQUER = (0.09, 0.065, 0.055)
RATTAN = (0.42, 0.11, 0.07)
LEATHER = (0.36, 0.22, 0.12)
HORN = (0.86, 0.8, 0.66)
CORD = (0.9, 0.86, 0.74)
BAMBOO = (0.72, 0.6, 0.38)
FEATHER = (0.93, 0.92, 0.88)
BAR = (0.16, 0.13, 0.12)
STEEL = (0.5, 0.52, 0.55)


def linear(c):
    """The colours above are written as a painter picks them (sRGB); a
    vertex colour is stored linear."""
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def to_blender(x, y, z):
    """glTF's axes (y up, z ahead) to Blender's (z up), which the exporter
    turns back."""
    return (x, -z, y)


class Builder:
    """Faces in one mesh, each with a colour of its own."""

    def __init__(self):
        self.bm = bmesh.new()
        self.colours = []

    def face(self, points, colour):
        verts = [self.bm.verts.new(to_blender(*p)) for p in points]
        self.bm.faces.new(verts)
        self.colours.append(colour)

    def tube(self, rings, colour, cap=True):
        """Joins rings of points, each a closed loop, side by side."""
        for a, b in zip(rings, rings[1:]):
            n = len(a)
            for i in range(n):
                j = (i + 1) % n
                self.face([a[i], b[i], b[j], a[j]], colour)
        if cap:
            self.face(list(reversed(rings[0])), colour)
            self.face(rings[-1], colour)

    def finish(self, name):
        mesh = bpy.data.meshes.new(name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        layer = mesh.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
        for poly, colour in zip(mesh.polygons, self.colours):
            for loop in poly.loop_indices:
                layer.data[loop].color = (*map(linear, colour), 1.0)
        mesh.color_attributes.active_color = layer
        for poly in mesh.polygons:
            poly.use_smooth = False
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


def stave_at(y):
    """The middle of the stave at height y, and how far along its limb (0 at
    the grip, 1 at the tip)."""
    reach = ABOVE if y >= 0 else BELOW
    u = abs(y) / reach
    # Drawn back by the string, and the last of each limb turned forward.
    z = -BRACE * u * u + 0.5 * max(0.0, u - 0.84) ** 2
    return z, u


def section(y, grow=1.0):
    """A loop round the stave at height y: four corners, tapering to the
    tips."""
    z, u = stave_at(y)
    w = (WIDE[0] + (WIDE[1] - WIDE[0]) * u) / 2 * grow
    d = (DEEP[0] + (DEEP[1] - DEEP[0]) * u) / 2 * grow
    return [(w, y, z + d), (-w, y, z + d), (-w, y, z - d), (w, y, z - d)]


def band(b, y, length, colour, grow=1.25):
    """A wrap round the stave, standing a little proud of it."""
    b.tube([section(y - length / 2, grow), section(y + length / 2, grow)], colour)


def yumi():
    b = Builder()
    steps = 24
    heights = sorted(
        {-BELOW + (BELOW + ABOVE) * i / steps for i in range(steps + 1)}
    )
    b.tube([section(y) for y in heights], LACQUER)
    # The grip's leather, and the rattan bound round the limbs.
    band(b, 0.03, 0.15, LEATHER, 1.18)
    for at in (0.16, 0.42, 0.7, 1.0, 1.22):
        band(b, at, 0.025, RATTAN)
    for at in (-0.12, -0.34, -0.55):
        band(b, at, 0.025, RATTAN)
    # Horn nocks at the tips, where the string is tied.
    for y in (ABOVE - 0.02, -BELOW + 0.02):
        band(b, y, 0.04, HORN, 1.4)
    return b.finish('Yumi')


def string():
    """The string, a mesh of its own, in two lengths that meet at the nocking
    point: the game draws that point back with the hand (src/render/art/
    archerClips.ts), so that the string is drawn too. Its ends stay at the
    tips; the vertices at the nocking point are the only ones at NOCK_Y."""
    b = Builder()
    top = (ABOVE - 0.03, stave_at(ABOVE - 0.03)[0] - 0.012)
    low = (-BELOW + 0.03, stave_at(-BELOW + 0.03)[0] - 0.012)
    nock = (NOCK_Y, (top[1] + low[1]) / 2)
    r = 0.004
    sides = 4

    def ring(y, z):
        return [
            (r * math.cos(a), y, z + r * math.sin(a))
            for a in (2 * math.pi * k / sides for k in range(sides))
        ]

    b.tube([ring(*low), ring(*nock)], CORD)
    b.tube([ring(*nock), ring(*top)], CORD)
    return b.finish('String')


def ya():
    b = Builder()
    length = 0.95
    r = 0.0055
    sides = 5

    def ring(z, radius=r):
        return [
            (radius * math.cos(a), radius * math.sin(a), z)
            for a in (2 * math.pi * k / sides for k in range(sides))
        ]

    b.tube([ring(0.0), ring(length - 0.06)], BAMBOO)
    # The steel head, a narrow point.
    head = ring(length - 0.06, r * 1.6)
    tip = (0.0, 0.0, length)
    for i in range(sides):
        b.face([head[i], head[(i + 1) % sides], tip], STEEL)
    b.face(list(reversed(head)), STEEL)
    # Three feathers near the nock, barred dark, standing out from the shaft.
    for k in range(3):
        a = 2 * math.pi * k / 3 + math.pi / 2
        out = (math.cos(a), math.sin(a))
        for z0, z1, colour in ((0.03, 0.07, FEATHER), (0.07, 0.1, BAR),
                               (0.1, 0.17, FEATHER)):
            def at(z, h):
                return (out[0] * (r + h), out[1] * (r + h), z)

            # The vane rises from the back and tapers to the front.
            h0 = 0.022 * min(1.0, (0.17 - z0) / 0.1)
            h1 = 0.022 * min(1.0, (0.17 - z1) / 0.1)
            quad = [at(z0, 0), at(z1, 0), at(z1, h1), at(z0, h0)]
            b.face(quad, colour)
            b.face(list(reversed(quad)), colour)
    return b.finish('Ya')


def export(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objs:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT, name),
        export_format='GLB',
        use_selection=True,
        export_vertex_color='ACTIVE',
        export_materials='NONE',
        export_normals=True,
        export_apply=True,
    )


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    os.makedirs(OUT, exist_ok=True)
    export([yumi(), string()], 'yumi.glb')
    export([ya()], 'ya.glb')


main()

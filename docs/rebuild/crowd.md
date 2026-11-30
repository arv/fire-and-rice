# Crowd test (T1)

Can three.js draw 300–500 walking, animated people, some carrying goods?
Measured on 2026-11-30. The page is in [tools/crowd](../../tools/crowd).

## Recommendation

**Use one instanced mesh per character model, skinned in the vertex shader
from a baked bone animation texture.** This is `bones` in the tables, and the
module is [tools/crowd/walker](../../tools/crowd/walker).

- It held 60 fps with 300, 500, 1000 and 2000 detailed people on screen.
- It needs under 1 ms of main-thread CPU for 1000 people. Ordinary skinned
  meshes need 20–50 ms.
- It plays real skeletal clips, so Mixamo animations work with it.
- Its animation texture is small and shared by every character on the same
  skeleton: 127 KB here, against 9.6 MB **per character** for vertex
  animation textures.

**Do not use one `SkinnedMesh` per person.** It costs two draw calls and a
full skeleton update on the CPU for each person. At 500 detailed people it
ran at 45–60 fps with nothing else to compute, and at 1000 at 20–37 fps.

## What was tested

- Ground: 160×160 square tiles with hills, 1,800 trees, 90 box buildings in
  four towns.
- People: 70% around the towns, 30% crossing the map. About 40% carry one of
  five goods. Some stand still, so clips cross-fade all the time.
- Camera: orthographic, 35° pitch and 30° yaw, as in the game. `far` shows
  the whole map, `mid` 48 tiles from top to bottom, `near` 14.
- Rendering as in the game: 4× MSAA, a 2048 shadow map (PCF), ACES tone
  mapping, Lambert materials.
- Two person meshes on a 22-bone skeleton with a Mixamo-like layout: `box`
  (204 triangles) and `synty` (the same shape cut to 3,264 triangles and
  2,550 vertices, standing in for a Synty character). Up to two bone weights
  a vertex.
- Three clips: walk, carry, idle.

| Approach | What it does |
|---|---|
| Skinned meshes | Stock three.js: a `SkinnedMesh`, skeleton and `AnimationMixer` per person. Only visible people are updated, once each. |
| Instanced, bone texture | One `InstancedMesh`. Clips are baked to a texture of bone matrices; the vertex shader skins from it. |
| Instanced, vertex texture | One `InstancedMesh`. Every vertex position and normal of every frame is baked (VAT). |
| Instanced, shader only | One `InstancedMesh`. Limbs swing by maths in the shader. No clips: the lower bound, not a real option. |

Carried goods are instanced the same way in all four (one mesh per kind),
following the chest bone.

## How it was measured

[bench.ts](../../tools/crowd/bench.ts) runs the production build in headless
Chrome on ANGLE Metal (Apple M5, 10 GPU cores) and draws 2880×1514.

- **fps** counts frames really drawn, under the game's frames-in-flight rule.
  The harness also counts `gl.flush` calls, and the two agreed on every row.
- **Main-thread CPU** is culling, posing and filling buffers plus
  `renderer.render`. Moving the people (under 0.3 ms) is not included.
- **GPU process CPU** is that Chrome process's CPU time per frame.
- **GPU ms** is the GPU time macOS charged to that process
  (`accumulatedGPUTime` in the IOAccelerator registry) per frame. WebGL's
  timer query is not usable on this Mac.
- **Uncapped** runs without vsync. The empty map reaches only 108 fps this
  way, so about 100 fps means "as fast as the harness goes".

### How far to trust the numbers

This Mac was in use. In runs 1 and 3, other processes took 20–60% of the
GPU, mostly WindowServer (about 35% by itself when sampled). VS Code took up
to 20% at times. Unreal Editor (`SamuraiExport`) was open,
its crash reporter held a full CPU core for much of the session, and tests
from other worktrees came and went. No `brush_app` was running. Nothing was
stopped.

- **Run 2 is left out of the tables.** The load average reached 23 and, in
  several rows, other programs took 70–80% of the GPU. In it the instanced
  approaches fell to 50–53 fps at 1000 detailed people. That is the one case
  where they missed 60.
- **CPU times vary by up to 3× between runs.** Probably this chip runs slower
  when there is little to do, plus the other load. Read the ranges, not any
  one figure. The gap between skinned and instanced is far larger than the
  noise.
- **GPU ms cannot rank the approaches.** The same configuration read 3.0 to
  4.9 ms. The empty map was 2.9–4.0 ms, and 1000 detailed instanced people
  5–9 ms.

## Results: whole map on screen, everybody drawn

Runs 1 and 3 (10 s each). CPU ranges also include the uncapped run for
`synty`. Draw calls and triangles include the shadow pass.

### Detailed people (3,264 triangles)

| People | Approach | fps (run 1 / 3) | Main-thread CPU ms | GPU process CPU ms | GPU ms | Draw calls | Triangles | Uncapped fps |
|--:|---|--:|--:|--:|--:|--:|--:|--:|
| 300 | Skinned meshes | 60 / 60 | 4.6–14.6 | 3.9–10.7 | 4.7–4.8 | 615 | 2.07 M | 65 |
| 300 | Instanced, bone texture | 60 / 60 | 0.2–0.5 | 1.3–2.9 | 3.0–4.9 | 17 | 2.07 M | 97 |
| 300 | Instanced, vertex texture | 60 / 60 | 0.3 | 1.5–2.0 | 4.2–4.5 | 17 | 2.07 M | 105 |
| 300 | Instanced, shader only | 60 / 60 | 0.2–0.3 | 0.9–2.0 | 4.0–4.6 | 17 | 2.07 M | 106 |
| 500 | Skinned meshes | 45 / 60 | 9.3–21.9 | 6.1–14.2 | 6.0–6.7 | 1015 | 3.38 M | 59 |
| 500 | Instanced, bone texture | 60 / 60 | 0.2–0.5 | 0.7–2.5 | 4.8–6.5 | 17 | 3.38 M | 105 |
| 500 | Instanced, vertex texture | 60 / 60 | 0.2–0.6 | 0.8–2.8 | 4.2–7.2 | 17 | 3.38 M | 102 |
| 500 | Instanced, shader only | 60 / 60 | 0.2–0.6 | 1.1–3.2 | 4.1–4.8 | 17 | 3.38 M | 108 |
| 1000 | Skinned meshes | 20 / 37 | 26.3–50.5 | 15.4–29.1 | 7.5–7.7 | 2015 | 6.65 M | 34 |
| 1000 | Instanced, bone texture | 60 / 60 | 0.3–0.8 | 1.1–3.9 | 6.7–7.8 | 17 | 6.65 M | 90 |
| 1000 | Instanced, vertex texture | 60 / 60 | 0.3–0.8 | 1.3–3.5 | 6.7–7.5 | 17 | 6.65 M | 73 |
| 1000 | Instanced, shader only | 60 / 60 | 0.4–0.8 | 2.0–3.3 | 4.9–8.2 | 17 | 6.65 M | 90 |

The load average rose to about 21 during the last two uncapped rows, so do
not read 73 against 90 as a difference between the approaches.

### Box people (204 triangles)

| People | Approach | fps (run 1 / 3) | Main-thread CPU ms | GPU process CPU ms | GPU ms | Draw calls | Triangles |
|--:|---|--:|--:|--:|--:|--:|--:|
| 300 | Skinned meshes | 60 / 60 | 7.2–13.1 | 5.3–10.4 | 3.9–5.2 | 615 | 0.23 M |
| 300 | Instanced, bone texture | 60 / 60 | 0.2–0.4 | 0.9–2.2 | 3.0–5.6 | 17 | 0.23 M |
| 300 | Instanced, vertex texture | 60 / 60 | 0.3–0.4 | 1.4–2.1 | 3.4–5.1 | 17 | 0.23 M |
| 300 | Instanced, shader only | 60 / 60 | 0.2–0.3 | 1.1–1.8 | 3.8–3.9 | 17 | 0.23 M |
| 500 | Skinned meshes | 53 / 59 | 10.9–18.4 | 7.6–12.5 | 4.2–4.6 | 1015 | 0.32 M |
| 500 | Instanced, bone texture | 60 / 60 | 0.2–0.4 | 0.9–1.7 | 3.8–4.5 | 17 | 0.32 M |
| 500 | Instanced, vertex texture | 60 / 60 | 0.2–0.4 | 1.0–1.8 | 3.5–4.4 | 17 | 0.32 M |
| 500 | Instanced, shader only | 60 / 60 | 0.2–0.3 | 1.0–1.5 | 3.2–3.7 | 17 | 0.32 M |
| 1000 | Skinned meshes | 48 / 34 | 20.5–29.0 | 12.2–17.4 | 4.6–4.8 | 2015 | 0.53 M |
| 1000 | Instanced, bone texture | 60 / 60 | 0.2–0.5 | 0.8–2.0 | 3.9–4.5 | 17 | 0.53 M |
| 1000 | Instanced, vertex texture | 60 / 60 | 0.3–0.4 | 1.2–1.9 | 3.9–4.5 | 17 | 0.53 M |
| 1000 | Instanced, shader only | 60 / 60 | 0.1–0.3 | 0.6–1.4 | 3.5–4.6 | 17 | 0.53 M |

Skinned cost barely depends on the mesh: it is skeletons and draw calls.

## Other variants

Single runs of 8–10 s (two for `mid` with bone textures), with a load
average of 7–17, so these are rougher.

| Variant | fps | Main-thread CPU ms |
|---|--:|--:|
| 1000, `near` (about 210 drawn), bone texture | 60 | 0.8 |
| 1000, `near`, skinned | 59 | 9.3 |
| 1000, `mid` (about 330 drawn), bone texture | 58–60 | 0.5–0.7 |
| 1000, `mid`, skinned | 38 | 24 |
| 500, **52 bones** (with fingers), bone texture | 59 | 0.7 |
| 500, 52 bones, skinned | 16 | 61 |
| 1000, no shadows, bone texture | 60 | 0.6 |
| 1000, no shadows, skinned | 22 | 43 |
| 1000, `near`, culling off, bone texture | 60 | 0.8 |
| 1000, no blending between baked frames | 59 | 0.7 |

**Where the instanced walker stops**, detailed people, all on screen:

| People | Triangles with shadows | fps |
|--:|--:|--:|
| 2000 | 13 M | 60 (twice) |
| 3000 | 20 M | 55 |
| 5000 | 33 M | 15 (twice) |
| 5000 box people | 2.2 M | 60 |

So the limit is triangles, not people or animation. The macOS GPU counter
gave implausibly low figures for the detailed 5000 rows, so no GPU time is
quoted for them. The drop from 55 to 15 fps is steeper than the triangle
count explains, and I did not find out why.

## Using the walker

[tools/crowd/walker](../../tools/crowd/walker) needs only three.js. Move the
folder as it is.

```ts
const bake = bakeBones(root, skeleton, clips); // once per skeleton
const crowd = new WalkerCrowd({geometry, bake, capacity: 1024});
scene.add(crowd.mesh);

// every frame
crowd.begin();
for (const p of visiblePeople) {
  crowd.add(matrix, tint, frameAt(crowd.clip(p.clip), p.phase));
}
crowd.end();
```

- **The caller culls.** Add only people in view. `main.ts` uses one sphere
  against the frustum for each person.
- **Phase comes from distance walked** (0.8 tiles a cycle here), so feet
  keep pace at any speed.
- **Cross-fade:** pass the old clip's frame and its remaining weight to
  `add`. The test fades over 0.2 s.
- **Goods, tools, weapons:** `boneMatrixAt(bake, bone, frame, out)`. The
  held item's matrix is `person × out`, with the item modelled in the mesh's
  bind space. Draw held items instanced, one mesh per kind (see
  `createGoods` in `approaches.ts`). It reads the nearest baked frame and
  ignores cross-fades, so an item can lag the hands very slightly.
- **Team colour:** a `tintMask` vertex attribute, 1 where the colour applies.
  Without the attribute nothing is tinted.
- **Material:** any `MeshLambertMaterial`, by vertex colour or texture. The
  crowd patches it, gives shadows a matching depth material, and disposes of
  both. Do not share that material with another mesh.
- **Picking:** raycasts against the mesh would see the bind pose. Pick from
  simulation positions instead.
- It depends on three's shader chunk names (checked with 0.185.1). Recheck
  after an upgrade.

## Synty characters and Mixamo clips

The bake takes exactly what three.js takes: a skeleton and `AnimationClip`s.

1. **Retarget offline.** Put the Mixamo clips on the Synty skeleton (upload
   the character to Mixamo, or retarget in Blender). Export GLB. Clip tracks
   bind by bone name, so names must match.
2. **Load** with `GLTFLoader`.
3. **Prepare the mesh.** `bindSpaceGeometry(mesh)` applies the bind matrix.
   Merge the parts of one character with `mergeGeometries`. This assumes they
   share one skin with the same joint order.
4. **Bake once** per skeleton, from a copy that sits at the origin with no
   transform of its own. All characters on that skeleton share the texture.
5. **One `WalkerCrowd` per character model:** two draw calls each (main and
   shadow). Fifteen models would be about 30.
6. **Textures:** pass `new MeshLambertMaterial({map})`. For team colour, add
   `tintMask` in the conversion step, painted in Blender or derived from the
   atlas UVs.

[gltf.html](../../tools/crowd/gltf.html) does steps 2–6, less the tint, with
the KayKit Knight from `public/models`: 23 bones, nine parts, one texture,
clips from a separate rig file. It matches three.js's own skinning by eye. It
needs the dev server, and moving or deleting those KayKit files breaks it.

**Memory** for 40 clips of 1.5 s at 30 fps (about 1,840 rows):

| | Size | Per |
|---|--:|---|
| Bone texture, 65 bones (48 bytes a bone a frame) | 5.5 MB | skeleton |
| Vertex texture, 2,550 vertices (32 bytes a vertex a frame) | 143 MB | character model |

That is why bone textures win over VAT, although both ran about equally fast.
The bake could use half floats and halve its size; not tried. One row is one
frame, and WebGL 2 only guarantees textures 2,048 rows high. This Mac allows
far more, but check phones if they matter, or keep the clip set under that.

Baking took 6–20 ms here for three clips. For a large clip set, time it, and
consider baking in the conversion step.

## For the renderer task (1C)

- **Readability is a bigger problem than speed.** With the whole map on
  screen a person is under 10 pixels tall and a carried good is a few pixels
  (see for yourself with `?view=far`). The game must be playable zoomed out,
  so try larger people and goods than true scale, or a size that grows as the
  camera pulls back.
- **Triangle budget.** The characters now in `public/models/japan` are about
  5,000–9,000 triangles (farmer and samurai; the others were not counted).
  500 at 9,000 is 9 M with shadows, inside what ran at 60 fps here, but the
  game also has buildings, ground cover and fog to pay for. A low-detail mesh
  for far zoom is one more `WalkerCrowd` on the same bake.

## Not verified

- Real Synty meshes and Mixamo clips. The box rig and the KayKit Knight stand
  in for them. The Knight check compares two pictures by eye, not pixels.
- Any browser but headless Chrome. Not Safari, not Dia, not a headed window,
  not a phone or a weaker GPU.
- The cost alongside the real game's rendering, simulation and UI.
- Clean GPU timings (see above).
- Faster ways to run skinned meshes, such as animating distant people less
  often. These would cut posing time but not draw calls.
- Four bone weights a vertex. The shader reads up to four; the box rig uses
  two, the Knight whatever its file has.

## Running it

```bash
pnpm dev
```

Then open `/tools/crowd/index.html`. Options are in the URL (see the top of
`main.ts`). Drag or WASD to pan, wheel to zoom.

```bash
pnpm exec vite build tools/crowd --base ./ --outDir /tmp/crowd-dist --emptyOutDir
```

```bash
node tools/crowd/bench.ts /tmp/crowd-dist "approach=bones&count=500&view=far"
```

```bash
pnpm exec tsc -p tools/crowd --noEmit
```

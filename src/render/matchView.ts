/**
 * The world view in placeholder shapes (viewApi.ts is the contract). No fog
 * is drawn yet. Task 1C owns this directory.
 */
import * as THREE from 'three';
import {tileIdx, inBounds} from '../shared/grid.ts';
import {buildingDef} from '../sim/defs/buildings.ts';
import {doorTile} from '../sim/footprint.ts';
import {BuildingShapes} from './buildingShapes.ts';
import {Camera} from './camera.ts';
import {batteryFramePacer} from './framePacer.ts';
import {FramesInFlight} from './framesInFlight.ts';
import {Ground} from './ground.ts';
import {GHOST_BAD, GHOST_OK, SELECTION, SKY} from './palette.ts';
import {UnitShapes} from './unitShapes.ts';
import type {Ghost, MatchView, MatchViewInit} from './viewApi.ts';

/** How near, in screen pixels, a click must be to take a unit. */
const PICK_RADIUS = 16;
/** Picking aims at a unit's middle, not its feet. */
const UNIT_MIDDLE = 0.35;

export function createMatchView(init: MatchViewInit): MatchView {
  const {canvas, world, units} = init;
  const renderer = new THREE.WebGLRenderer({canvas, antialias: true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  const sun = new THREE.DirectionalLight(0xfff2d8, 1.6);
  sun.position.set(30, 60, 20);
  scene.add(new THREE.HemisphereLight(0xdfefff, 0x4a4030, 1.5), sun);

  const camera = new Camera(canvas, world.map);
  const ground = new Ground(world.map);
  const buildings = new BuildingShapes();
  const people = new UnitShapes();
  buildings.update(world.buildings);

  const outline = (colour: number): THREE.LineSegments => {
    const lines = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 0.05, 1)),
      new THREE.LineBasicMaterial({color: colour}),
    );
    lines.visible = false;
    return lines;
  };
  const selectedBox = outline(SELECTION);
  const ghostBox = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshLambertMaterial({transparent: true, opacity: 0.45}),
  );
  const ghostDoor = outline(GHOST_OK);
  ghostBox.visible = false;
  let selectedId = -1;

  scene.add(
    ground.group,
    buildings.group,
    people.group,
    selectedBox,
    ghostBox,
    ghostDoor,
  );

  const frames = new FramesInFlight(
    renderer.getContext() as WebGL2RenderingContext,
  );
  const pacer = batteryFramePacer();
  let last = performance.now();

  const resize = (): void => {
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    camera.resize();
  };
  resize();

  const showSelectedBuilding = (): void => {
    const b = world.buildings.get(selectedId);
    selectedBox.visible = b !== undefined;
    if (!b) return;
    const side = buildingDef(b.type).size;
    selectedBox.scale.set(side + 0.1, 1, side + 0.1);
    selectedBox.position.set(b.x + side / 2, 0.05, b.y + side / 2);
  };

  const ray = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const hit = new THREE.Vector3();
  const groundAt = (
    clientX: number,
    clientY: number,
  ): {x: number; y: number} | null => {
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera(
      new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      ),
      camera.three,
    );
    return ray.ray.intersectPlane(plane, hit) ? {x: hit.x, y: hit.z} : null;
  };

  const projected = new THREE.Vector3();
  const toScreen = (x: number, y: number): {x: number; y: number} => {
    const rect = canvas.getBoundingClientRect();
    projected.set(x, UNIT_MIDDLE, y).project(camera.three);
    return {
      x: rect.left + ((projected.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - projected.y) / 2) * rect.height,
    };
  };

  return {
    update(changes) {
      if (changes.allTiles) ground.refresh(null);
      else ground.refresh(changes.tiles);
      if (changes.buildings) {
        buildings.update(world.buildings);
        showSelectedBuilding();
      }
    },
    frame(nowMs) {
      if (!frames.ready() || !pacer.due(nowMs)) return false;
      camera.step(Math.min(0.1, Math.max(0, (nowMs - last) / 1000)));
      last = nowMs;
      people.update(units, nowMs);
      renderer.render(scene, camera.three);
      frames.drawn();
      return true;
    },
    pick(clientX, clientY) {
      const at = groundAt(clientX, clientY);
      if (!at) return null;
      const tileX = Math.floor(at.x);
      const tileY = Math.floor(at.y);
      const {map} = world;
      if (!inBounds(tileX, tileY, map.size)) return null;
      let unitId = -1;
      let best = PICK_RADIUS;
      for (const u of people.drawn) {
        const s = toScreen(u.x, u.y);
        const d = Math.hypot(s.x - clientX, s.y - clientY);
        if (d < best) {
          best = d;
          unitId = u.id;
        }
      }
      return {
        x: at.x,
        y: at.y,
        tileX,
        tileY,
        unitId,
        buildingId: map.buildingAt[tileIdx(tileX, tileY, map.size)]!,
      };
    },
    unitsInRect(x0, y0, x1, y1) {
      const out: number[] = [];
      for (const u of people.drawn) {
        const s = toScreen(u.x, u.y);
        if (
          s.x >= Math.min(x0, x1) &&
          s.x <= Math.max(x0, x1) &&
          s.y >= Math.min(y0, y1) &&
          s.y <= Math.max(y0, y1)
        ) {
          out.push(u.id);
        }
      }
      return out;
    },
    setSelection(selection) {
      people.select(selection.unitIds);
      selectedId = selection.buildingId;
      showSelectedBuilding();
    },
    setGhost(ghost: Ghost | null) {
      ghostBox.visible = ghost !== null;
      ghostDoor.visible = ghost !== null;
      if (!ghost) return;
      const side = buildingDef(ghost.building).size;
      const colour = ghost.ok ? GHOST_OK : GHOST_BAD;
      ghostBox.scale.set(side, 0.6, side);
      ghostBox.position.set(ghost.x + side / 2, 0.3, ghost.y + side / 2);
      (ghostBox.material as THREE.MeshLambertMaterial).color.set(colour);
      const door = doorTile({x: ghost.x, y: ghost.y, side}, ghost.facing);
      ghostDoor.position.set(door.x + 0.5, 0.05, door.y + 0.5);
      (ghostDoor.material as THREE.LineBasicMaterial).color.set(colour);
    },
    setDebugOverlay() {
      // Task 1C draws it.
    },
    focusOn: (x, y) => camera.focusOn(x, y),
    viewCorners() {
      const r = canvas.getBoundingClientRect();
      return [
        [r.left, r.top],
        [r.right, r.top],
        [r.right, r.bottom],
        [r.left, r.bottom],
      ].map(([x, y]) => groundAt(x!, y!) ?? {x: 0, y: 0});
    },
    // The placeholder view draws no fog.
    fog: () => null,
    resize,
    dispose() {
      camera.dispose();
      frames.dispose();
      renderer.dispose();
    },
  };
}

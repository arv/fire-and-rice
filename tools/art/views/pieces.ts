/** Raw pieces in a row with their pivots marked: for writing recipes. */
import * as THREE from 'three';
import type {ArtLibrary} from '../lib/artLibrary.ts';
import type {Stage} from '../lib/stage.ts';

export async function showPieces(
  stage: Stage,
  library: ArtLibrary,
  query: URLSearchParams,
): Promise<string> {
  const match = new RegExp(query.get('match') ?? '^SM_Bld_Wall_0');
  const names = library
    .names()
    .filter(n => match.test(n))
    .slice(0, 48);
  const across = Math.ceil(Math.sqrt(names.length * 1.6));
  const gap = Number(query.get('gap') ?? 5);
  let triangles = 0;
  for (const [i, name] of names.entries()) {
    const object = await library.piece(name);
    const x = ((i % across) - (across - 1) / 2) * gap;
    const z = (Math.floor(i / across) - (names.length / across - 1) / 2) * gap;
    object.position.set(x, 0, z);
    const axes = new THREE.AxesHelper(0.8);
    axes.position.copy(object.position);
    stage.scene.add(object, axes);
    const short = name.replace(/^S[MK]_(Bld_|Prop_|Wep_|Env_|Chr_)?/, '');
    stage.label(short, new THREE.Vector3(x, -0.2, z + gap * 0.3));
    triangles += library.triangles(name);
  }
  stage.ground(Math.ceil(across * gap + 6));
  stage.frame({
    target: new THREE.Vector3(),
    distance: across * gap * 1.5,
    pitch: Number(query.get('pitch') ?? 35),
    yaw: Number(query.get('yaw') ?? 20),
  });
  return `${names.length} pieces, ${triangles} triangles`;
}

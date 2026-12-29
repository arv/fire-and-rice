/**
 * Loads pieces of the Synty pack by file name and gives them their textures.
 * The GLBs carry only material names; `textures/materials.json` says which
 * texture each name uses, so every piece shares one material per name.
 */
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone as cloneSkinned} from 'three/addons/utils/SkeletonUtils.js';

interface MaterialEntry {
  parent: string;
  base?: string;
  normal?: string;
  leaf?: string;
}

/**
 * Characters take their skin colour from a patch of the palette that Unreal
 * tinted and the export leaves white. In UVs: left, top, right, bottom.
 */
const SKIN_PATCH = [0.008, 0.79, 0.062, 0.838] as const;
const SKIN_COLOUR = '#d3a079';

interface Manifest {
  [key: string]: {materials: string[]; triangles: number};
}

export class ArtLibrary {
  #url: string;
  #keys = new Map<string, string>();
  #manifest: Manifest;
  #entries: Record<string, MaterialEntry>;
  #materials = new Map<string, THREE.Material>();
  #textures = new Map<string, THREE.Texture>();
  #pieces = new Map<string, Promise<THREE.Object3D>>();
  #loader = new GLTFLoader();
  #loading = new THREE.LoadingManager();
  #textureLoader = new THREE.TextureLoader(this.#loading);
  #pending: Promise<void>[] = [];

  constructor(
    url: string,
    manifest: Manifest,
    entries: Record<string, MaterialEntry>,
  ) {
    this.#url = url;
    this.#manifest = manifest;
    this.#entries = entries;
    for (const key of Object.keys(manifest)) {
      const name = key.slice(key.lastIndexOf('/') + 1, -'.glb'.length);
      // The Samurai pack wins where the generic pack repeats a name.
      if (
        !this.#keys.has(name) ||
        key.startsWith('PolygonSamuraiEmpire/Models')
      ) {
        this.#keys.set(name, key);
      }
    }
  }

  has(name: string): boolean {
    return this.#keys.has(name);
  }

  names(): string[] {
    return [...this.#keys.keys()].sort();
  }

  /** A fresh copy of a piece. Copies share geometry and materials. */
  async piece(name: string): Promise<THREE.Object3D> {
    const key = this.#keys.get(name);
    if (!key) throw new Error(`no piece called ${name}`);
    let loaded = this.#pieces.get(name);
    if (!loaded) {
      loaded = this.#load(key);
      this.#pieces.set(name, loaded);
    }
    return cloneSkinned(await loaded);
  }

  /** The shared material for one of the pack's material names. */
  material(name: string): THREE.Material {
    let material = this.#materials.get(name);
    if (!material) {
      material = this.#makeMaterial(name);
      this.#materials.set(name, material);
    }
    return material;
  }

  /** A texture of the pack's: a picture, or with `NoColorSpace` numbers. */
  texture(
    file: string,
    colorSpace: THREE.ColorSpace = THREE.SRGBColorSpace,
  ): THREE.Texture {
    let texture = this.#textures.get(file);
    if (!texture) {
      let done: () => void = () => {};
      this.#pending.push(new Promise(r => (done = r)));
      texture = this.#textureLoader.load(
        `${this.#url}textures/${file}`,
        () => done(),
        undefined,
        () => done(),
      );
      texture.name = file;
      texture.colorSpace = colorSpace;
      texture.flipY = false;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.anisotropy = 4;
      this.#textures.set(file, texture);
    }
    return texture;
  }

  /** A copy of a character's material with its skin painted in. */
  #skinMaterial(name: string): THREE.Material {
    const key = `skin:${name}`;
    let material = this.#materials.get(key);
    const file = this.#entries[name]?.base;
    if (!material && file) {
      const copy = new THREE.MeshLambertMaterial();
      copy.name = key;
      this.#materials.set(key, copy);
      this.#pending.push(
        new THREE.ImageLoader()
          .loadAsync(`${this.#url}textures/${file}`)
          .then(image => {
            const canvas = document.createElement('canvas');
            canvas.width = image.width;
            canvas.height = image.height;
            const g = canvas.getContext('2d')!;
            g.drawImage(image, 0, 0);
            const [left, top, right, bottom] = SKIN_PATCH;
            g.fillStyle = SKIN_COLOUR;
            g.fillRect(
              left * image.width,
              top * image.height,
              (right - left) * image.width,
              (bottom - top) * image.height,
            );
            const texture = new THREE.CanvasTexture(canvas);
            texture.colorSpace = THREE.SRGBColorSpace;
            texture.flipY = false;
            copy.map = texture;
            copy.needsUpdate = true;
          }),
      );
      material = copy;
    }
    return material ?? this.material(name);
  }

  /** Resolves once every texture asked for so far has arrived. */
  async texturesReady(): Promise<void> {
    await Promise.all(this.#pending);
  }

  triangles(name: string): number {
    const key = this.#keys.get(name);
    return key ? this.#manifest[key]!.triangles : 0;
  }

  async #load(key: string): Promise<THREE.Object3D> {
    const gltf = await this.#loader.loadAsync(this.#url + key);
    gltf.scene.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      const old = object.material as THREE.Material | THREE.Material[];
      const pick = (m: THREE.Material): THREE.Material =>
        object instanceof THREE.SkinnedMesh
          ? this.#skinMaterial(m.name)
          : this.material(m.name);
      object.material = Array.isArray(old) ? old.map(pick) : pick(old);
      object.castShadow = true;
      object.receiveShadow = true;
    });
    return gltf.scene;
  }

  #makeMaterial(name: string): THREE.Material {
    const entry = this.#entries[name];
    const material = new THREE.MeshLambertMaterial();
    material.name = name;
    if (name.includes('Water') || entry?.parent.includes('Water')) {
      material.color.set(0x3f7d99);
      return material;
    }
    if (name.includes('Glass')) {
      material.color.set(0xefe6cc);
      return material;
    }
    const file = entry?.base ?? entry?.leaf;
    if (!file) {
      material.color.set(0x9a9488);
      return material;
    }
    material.map = this.texture(file);
    // Not the leaves': flat cards that light themselves, with nothing to lean.
    if (entry?.base && entry.normal) {
      material.normalMap = this.texture(entry.normal, THREE.NoColorSpace);
      // Its green leans up, and the picture's rows run down.
      material.normalScale.y = -1;
    }
    if (
      entry!.parent === 'M_Foilage_01' ||
      entry!.parent.includes('Transparent')
    ) {
      material.alphaTest = 0.4;
      material.side = THREE.DoubleSide;
      // Leaves are flat cards, which a low sun leaves nearly black.
      material.emissive.set(0x555555);
      material.emissiveMap = material.map;
    }
    return material;
  }
}

export async function loadArtLibrary(url = '/art/'): Promise<ArtLibrary> {
  const json = async <T>(path: string): Promise<T> => {
    const response = await fetch(url + path);
    if (!response.ok) {
      throw new Error(
        `${url}${path}: ${response.status}. Start the page with ` +
          'tools/art/vite.config.ts and check the private art folder.',
      );
    }
    return (await response.json()) as T;
  };
  const [manifest, materials] = await Promise.all([
    json<Manifest>('manifest.json'),
    json<{materials: Record<string, MaterialEntry>}>('textures/materials.json'),
  ]);
  return new ArtLibrary(url, manifest, materials.materials);
}

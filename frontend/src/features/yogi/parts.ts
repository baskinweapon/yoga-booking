/** Причёски и аксессуары (frontend/public/yogi/parts.glb, собраны скриптом frontend/tools/yogi-parts.py). Грузятся один раз. */
import type { Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type Parts = Map<string, Object3D>;

const URL_PARTS = `${import.meta.env.BASE_URL}yogi/parts.glb`;
let cache: Promise<Parts> | null = null;

export function loadParts(): Promise<Parts> {
  cache ??= new GLTFLoader()
    .loadAsync(URL_PARTS)
    .then((gltf) => {
      const map: Parts = new Map();
      for (const node of gltf.scene.children) map.set(node.name, node);
      return map;
    })
    .catch((err: unknown) => {
      cache = null; // попробуем снова при следующем открытии
      throw err;
    });
  return cache;
}

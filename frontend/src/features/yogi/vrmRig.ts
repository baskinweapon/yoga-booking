/** VRM-аватар (VRoid Studio → Export VRM) как Rig: нормализованные кости, мимика, физика волос. */
import { VRMLoaderPlugin, VRMUtils, type VRM, type VRMHumanBoneName } from '@pixiv/three-vrm';
import { Mesh, Vector3, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { BoneName, Rig } from './rig';

export async function loadVrmRig(url: string, onProgress?: (ratio: number) => void): Promise<Rig> {
  const loader = new GLTFLoader();
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.loadAsync(url, (e) => {
    if (e.total) onProgress?.(e.loaded / e.total);
  });
  const vrm = gltf.userData.vrm as VRM | undefined;
  if (!vrm) throw new Error('Not a VRM file');

  VRMUtils.removeUnnecessaryVertices(gltf.scene);
  VRMUtils.combineSkeletons(gltf.scene);
  // VRM 0.x смотрит на −Z — разворачиваем к камере
  VRMUtils.rotateVRM0(vrm);
  const mirrored = vrm.meta.metaVersion === '0';

  vrm.scene.traverse((o) => {
    if (o instanceof Mesh) {
      o.castShadow = true;
      o.frustumCulled = false; // скин-меши при позах выходят за исходные границы
    }
  });

  const hum = vrm.humanoid;
  const node = (n: BoneName) => hum.getNormalizedBoneNode(n as VRMHumanBoneName);
  const world = (n: BoneName) => hum.getRawBoneNode(n as VRMHumanBoneName)?.getWorldPosition(new Vector3());
  vrm.scene.updateMatrixWorld(true);
  const hip = world('leftUpperLeg');
  const knee = world('leftLowerLeg');
  const ankle = world('leftFoot');
  const head = world('head');
  const legLength = hip && knee && ankle ? hip.distanceTo(knee) + knee.distanceTo(ankle) : 0.8;
  const height = head ? head.y + 0.15 : 1.6;

  return {
    root: vrm.scene,
    bone: (n) => node(n),
    legLength,
    height,
    mirrored,
    setExpression: (name, value) => {
      if (name !== 'curl') vrm.expressionManager?.setValue(name, value);
    },
    lookAt: (target: Object3D | null) => {
      if (vrm.lookAt) vrm.lookAt.target = target ?? undefined;
    },
    update: (dt) => vrm.update(dt),
    dispose: () => VRMUtils.deepDispose(vrm.scene),
  };
}

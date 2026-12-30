import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export interface SplitWeaponAsset {
  id: string;
  name: string;
  triangles: number;
  mesh: THREE.Group;
}

export interface WeaponPackResult {
  fileName: string;
  weapons: SplitWeaponAsset[];
  totalTriangles: number;
}

function countObjTris(obj: THREE.Object3D): number {
  let tris = 0;
  obj.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh || !m.geometry) return;
    tris += m.geometry.index ? m.geometry.index.count / 3 : (m.geometry.attributes.position?.count || 0) / 3;
  });
  return Math.round(tris);
}

/**
 * Normalizes any extracted gun group so its longest barrel axis aligns along +Z,
 * grip/center sits cleanly at origin, and scale matches realistic handheld size.
 */
function normalizeWeaponGroup(raw: THREE.Object3D, name: string): SplitWeaponAsset {
  const wrapper = new THREE.Group();
  wrapper.name = `Weapon_${name}`;

  const clone = raw.clone(true);
  clone.position.set(0, 0, 0);
  clone.rotation.set(0, 0, 0);
  clone.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(clone);
  const size = box.getSize(new THREE.Vector3());

  // Rotate longest horizontal axis along +Z barrel direction
  if (size.x > size.z && size.x >= size.y) {
    clone.rotation.y = Math.PI / 2;
  } else if (size.y > size.z && size.y > size.x) {
    clone.rotation.x = Math.PI / 2;
  }
  clone.updateMatrixWorld(true);

  const b2 = new THREE.Box3().setFromObject(clone);
  const s2 = b2.getSize(new THREE.Vector3());
  const longest = Math.max(s2.x, s2.y, s2.z, 0.001);

  // Heuristic handheld scale: pistols ~0.34m, rifles/SMGs/shotguns ~0.78m
  const lower = name.toLowerCase();
  const isSidearm = /pistol|glock|deagle|revolver|handgun|9mm|beretta|usp/.test(lower);
  const targetLen = isSidearm ? 0.34 : 0.78;
  const scale = targetLen / longest;
  clone.scale.multiplyScalar(scale);
  clone.updateMatrixWorld(true);

  const b3 = new THREE.Box3().setFromObject(clone);
  const c3 = b3.getCenter(new THREE.Vector3());
  clone.position.sub(c3);

  clone.traverse((child) => {
    const m = child as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    m.receiveShadow = true;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      const std = mat as THREE.MeshStandardMaterial;
      if (std?.map) std.map.colorSpace = THREE.SRGBColorSpace;
    }
  });

  wrapper.add(clone);
  return {
    id: `wpn_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Math.random().toString(36).slice(2, 6)}`,
    name: name.replace(/[_-]+/g, ' ').trim() || 'Weapon',
    triangles: countObjTris(wrapper),
    mesh: wrapper,
  };
}

/**
 * Loads a multi-gun Guns Pack (.FBX / .GLB / .GLTF), automatically detects & splits
 * every individual firearm inside into separate ready-to-equip handheld models!
 */
export async function loadAndSplitWeaponPack(file: File): Promise<WeaponPackResult> {
  const url = URL.createObjectURL(file);
  const ext = file.name.toLowerCase().split('.').pop() || 'glb';

  try {
    let rootObj: THREE.Object3D;
    if (ext === 'fbx') {
      rootObj = await new FBXLoader().loadAsync(url);
    } else {
      const gltf = await new GLTFLoader().loadAsync(url);
      rootObj = gltf.scene;
    }

    // Strategy 1: Split top-level direct children if pack groups each gun as a child node
    const candidateGroups: THREE.Object3D[] = [];
    const directChildren = rootObj.children.filter((ch) => {
      let hasMesh = false;
      ch.traverse((n) => {
        if ((n as THREE.Mesh).isMesh) hasMesh = true;
      });
      return hasMesh;
    });

    if (directChildren.length >= 2) {
      candidateGroups.push(...directChildren);
    } else if (directChildren.length === 1 && directChildren[0].children.length >= 2) {
      // Unwrap single scene container (common in Blender FBX/GLB exports!)
      for (const sub of directChildren[0].children) {
        let hasMesh = false;
        sub.traverse((n) => {
          if ((n as THREE.Mesh).isMesh) hasMesh = true;
        });
        if (hasMesh) candidateGroups.push(sub);
      }
    }

    // Strategy 2: Fallback to individual non-empty leaf meshes if hierarchy is flat
    if (candidateGroups.length === 0) {
      rootObj.traverse((n) => {
        const m = n as THREE.Mesh;
        if (m.isMesh && m.geometry && countObjTris(m) >= 12) {
          candidateGroups.push(m);
        }
      });
    }

    const weapons: SplitWeaponAsset[] = [];
    const cap = Math.min(24, candidateGroups.length);
    for (let i = 0; i < cap; i++) {
      const cand = candidateGroups[i];
      const rawName = cand.name && cand.name.trim().length > 0 ? cand.name : `Gun ${i + 1}`;
      weapons.push(normalizeWeaponGroup(cand, rawName));
    }

    if (weapons.length === 0) {
      throw new Error('No gun meshes found inside the uploaded file.');
    }

    const totalTriangles = weapons.reduce((acc, w) => acc + w.triangles, 0);
    return {
      fileName: file.name,
      weapons,
      totalTriangles,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function disposeWeaponAsset(asset: SplitWeaponAsset): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  asset.mesh.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry && !geos.has(m.geometry)) {
      m.geometry.dispose();
      geos.add(m.geometry);
    }
    if (m.material) {
      const list = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of list) {
        if (mat && !mats.has(mat)) {
          mat.dispose();
          mats.add(mat);
        }
      }
    }
  });
}

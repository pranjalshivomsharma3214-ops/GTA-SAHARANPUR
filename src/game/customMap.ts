import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { CustomMapSlotId, MapSlotInfo } from './types';
import type { ColliderBox } from './world';

export interface LoadedCustomMap {
  slot: CustomMapSlotId;
  root: THREE.Group;
  groundMeshes: THREE.Mesh[];
  colliders: ColliderBox[];
  radiusM: number;
  info: MapSlotInfo;
  getGroundHeight: (x: number, z: number) => number;
  dispose: () => void;
}

// Pre-allocated raycaster helpers (zero GC inside simulation loop!)
const _raycaster = new THREE.Raycaster();
const _rayOrigin = new THREE.Vector3();
const _rayDown = new THREE.Vector3(0, -1, 0);
const _hits: THREE.Intersection[] = [];

const GROUND_NAME_RE =
  /road|street|ground|floor|terrain|asphalt|pavement|sidewalk|bridge|ramp|highway|track|plane|land|park|grass|plaza|square|lane|path|surface|drive/i;
const SOLID_NAME_RE =
  /building|house|wall|tower|block|pillar|shop|mall|apart|office|facade|fence|tree|pole|arch|column|shed|villa|temple|mosque|station|garage/i;

function countTris(obj: THREE.Object3D): number {
  let tris = 0;
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const g = mesh.geometry;
    tris += g.index ? g.index.count / 3 : (g.attributes.position?.count || 0) / 3;
  });
  return Math.round(tris);
}

/**
 * Loads a custom 3D city map (.GLB / .GLTF / .FBX), normalizes scale/grounding,
 * auto-classifies walkable/drivable ground meshes vs solid building colliders,
 * and exposes real-time downward raycast ground height sampling so players &
 * vehicles drive across imported bridges, ramps, hills, and streets accurately.
 */
export async function loadCustomCityMap(
  slot: CustomMapSlotId,
  file: File,
  scaleMultiplier = 1.0,
): Promise<LoadedCustomMap> {
  const url = URL.createObjectURL(file);
  const ext = file.name.toLowerCase().split('.').pop() || 'glb';

  try {
    let sceneObj: THREE.Object3D;
    if (ext === 'fbx') {
      const fbxLoader = new FBXLoader();
      sceneObj = await fbxLoader.loadAsync(url);
    } else {
      const gltfLoader = new GLTFLoader();
      const gltf = await gltfLoader.loadAsync(url);
      sceneObj = gltf.scene;
    }

    const root = new THREE.Group();
    root.name = `CustomCityMap_Slot${slot}`;
    root.add(sceneObj);

    // Measure raw bounds and normalize so 1.0x fits cleanly inside ~280m playable span
    sceneObj.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(sceneObj);
    if (rawBox.isEmpty()) {
      throw new Error('Map file contains no valid 3D geometry.');
    }
    const rawSize = rawBox.getSize(new THREE.Vector3());
    const rawSpan = Math.max(rawSize.x, rawSize.z, 0.01);

    // Auto-scale small dioramas or huge cm/mm FBX exports cleanly to 280m base span
    let baseScale = 1.0;
    if (rawSpan > 1200 || rawSpan < 80) {
      baseScale = 280 / rawSpan;
    }
    const safeMult = THREE.MathUtils.clamp(scaleMultiplier, 0.25, 4.0);
    sceneObj.scale.multiplyScalar(baseScale * safeMult);
    sceneObj.updateMatrixWorld(true);

    // Center horizontally at (0, 0) and rest lowest surface flush at Y = 0
    const normBox = new THREE.Box3().setFromObject(sceneObj);
    const center = normBox.getCenter(new THREE.Vector3());
    sceneObj.position.x -= center.x;
    sceneObj.position.z -= center.z;
    sceneObj.position.y -= normBox.min.y;
    sceneObj.updateMatrixWorld(true);

    const finalBox = new THREE.Box3().setFromObject(root);
    const finalSize = finalBox.getSize(new THREE.Vector3());
    const radiusM = Math.max(80, Math.min(480, Math.max(finalSize.x, finalSize.z) * 0.5 + 16));

    // Traverse meshes: fix materials, shadows, and auto-classify ground vs solid colliders
    const groundMeshes: THREE.Mesh[] = [];
    const colliders: ColliderBox[] = [];
    const mBox = new THREE.Box3();
    const mSize = new THREE.Vector3();

    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;

      mesh.castShadow = true;
      mesh.receiveShadow = true;

      // Ensure double-sided roads/terrain & proper sRGB albedo color space
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m) continue;
        const std = m as THREE.MeshStandardMaterial;
        if (std.map) {
          std.map.colorSpace = THREE.SRGBColorSpace;
        }
        std.needsUpdate = true;
      }

      const name = `${mesh.name || ''} ${mesh.parent?.name || ''}`;
      mBox.setFromObject(mesh);
      if (mBox.isEmpty()) return;
      mBox.getSize(mSize);
      const maxH = Math.max(mSize.x, mSize.z);

      const looksLikeGround =
        GROUND_NAME_RE.test(name) ||
        (mSize.y <= 3.2 && maxH >= Math.max(6, mSize.y * 4.5));

      if (looksLikeGround) {
        for (const m of mats) {
          if (m) m.side = THREE.DoubleSide;
        }
        groundMeshes.push(mesh);
        return;
      }

      // Solid obstacle box collider (skip giant outer sky/terrain wrappers & tiny pebbles)
      const looksSolid = SOLID_NAME_RE.test(name) || mSize.y >= 2.2;
      if (
        looksSolid &&
        colliders.length < 220 &&
        mSize.y >= 1.8 &&
        mSize.x >= 1.1 &&
        mSize.z >= 1.1 &&
        mSize.x <= 95 &&
        mSize.z <= 95 &&
        mBox.min.y <= 3.5
      ) {
        colliders.push({
          minX: mBox.min.x,
          maxX: mBox.max.x,
          minZ: mBox.min.z,
          maxZ: mBox.max.z,
          topY: mBox.max.y,
        });
      }
    });

    // If no explicit ground mesh matched, allow raycasting against all meshes as safe fallback
    if (groundMeshes.length === 0) {
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh && mesh.geometry) {
          groundMeshes.push(mesh);
        }
      });
    }

    const getGroundHeight = (x: number, z: number): number => {
      if (groundMeshes.length === 0) return 0;
      _rayOrigin.set(x, 220, z);
      _raycaster.set(_rayOrigin, _rayDown);
      _raycaster.far = 360;
      _hits.length = 0;
      _raycaster.intersectObjects(groundMeshes, false, _hits);
      if (_hits.length > 0) {
        const y = _hits[0].point.y;
        return Number.isFinite(y) ? Math.max(-4, Math.min(180, y)) : 0;
      }
      return 0;
    };

    const dispose = () => {
      const geos = new Set<THREE.BufferGeometry>();
      const mats = new Set<THREE.Material>();
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry && !geos.has(mesh.geometry)) {
          mesh.geometry.dispose();
          geos.add(mesh.geometry);
        }
        if (mesh.material) {
          const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of list) {
            if (m && !mats.has(m)) {
              const std = m as THREE.MeshStandardMaterial;
              std.map?.dispose();
              std.normalMap?.dispose();
              std.roughnessMap?.dispose();
              m.dispose();
              mats.add(m);
            }
          }
        }
      });
    };

    const info: MapSlotInfo = {
      slot,
      label: `Map Slot ${slot}`,
      fileName: file.name,
      isLoaded: true,
      triangles: countTris(root),
      groundMeshCount: groundMeshes.length,
      colliderCount: colliders.length,
      scaleMultiplier: safeMult,
      radiusM: Math.round(radiusM),
    };

    return {
      slot,
      root,
      groundMeshes,
      colliders,
      radiusM,
      info,
      getGroundHeight,
      dispose,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function createEmptyMapSlots(scaleMultipliers?: Partial<Record<CustomMapSlotId, number>>): MapSlotInfo[] {
  const slots: CustomMapSlotId[] = [1, 2, 3, 4];
  return slots.map((slot) => ({
    slot,
    label: `Map Slot ${slot}`,
    fileName: 'Empty Slot',
    isLoaded: false,
    triangles: 0,
    groundMeshCount: 0,
    colliderCount: 0,
    scaleMultiplier: scaleMultipliers?.[slot] ?? 1.0,
    radiusM: 0,
  }));
}

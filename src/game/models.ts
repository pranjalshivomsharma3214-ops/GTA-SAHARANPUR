import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { ProceduralTexturePack } from './textures';
import type { AnimClipSource, CharacterAnimState, LoadedModelInfo, VehicleCategory, VehicleKind } from './types';

interface BoneBinding {
  node: THREE.Object3D;
  restQuat: THREE.Quaternion;
  restPos: THREE.Vector3;
}

export interface HumanoidBoneMap {
  hips?: BoneBinding;
  spine?: BoneBinding;
  chest?: BoneBinding;
  neck?: BoneBinding;
  head?: BoneBinding;
  leftUpperArm?: BoneBinding;
  rightUpperArm?: BoneBinding;
  leftLowerArm?: BoneBinding;
  rightLowerArm?: BoneBinding;
  leftUpperLeg?: BoneBinding;
  rightUpperLeg?: BoneBinding;
  leftLowerLeg?: BoneBinding;
  rightLowerLeg?: BoneBinding;
}

export interface CharacterRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  isCustomGLB: boolean;
  info: LoadedModelInfo;
  // Built-in Ultra High-Poly limb refs
  hips?: THREE.Group;
  torso?: THREE.Group;
  head?: THREE.Group;
  leftArm?: THREE.Group;
  rightArm?: THREE.Group;
  leftForearm?: THREE.Group;
  rightForearm?: THREE.Group;
  leftLeg?: THREE.Group;
  rightLeg?: THREE.Group;
  leftShin?: THREE.Group;
  rightShin?: THREE.Group;
  weapon?: THREE.Group;
  muzzleFlash?: THREE.Mesh;
  backpack?: THREE.Group;
  parachute?: THREE.Group;
  // Custom GLB animation mixer & skeletal bone map fallback
  modelRoot?: THREE.Object3D;
  mixer?: THREE.AnimationMixer;
  actions: Partial<Record<CharacterAnimState, THREE.AnimationAction>>;
  clipSources: Partial<Record<CharacterAnimState, AnimClipSource>>;
  activeAction?: THREE.AnimationAction;
  boneMap?: HumanoidBoneMap;
  boneLookup?: Map<string, string>; // normalized bone name -> exact skeleton node name
  isTPose?: boolean;
  facingOffsetDeg?: number;
  hasEmbeddedClips: boolean;
  animTime: number;
  lastState: CharacterAnimState;
}

export interface VehicleRig {
  root: THREE.Group;
  bodyTilt: THREE.Group;
  isCustomGLB: boolean;
  info: LoadedModelInfo;
  kind: VehicleKind;
  wheels: THREE.Object3D[]; // Spin wrappers (rotate X strictly around axle center!)
  frontWheelPivots: THREE.Object3D[]; // Steer wrappers (rotate Y strictly around kingpin!)
  steeringWheel?: THREE.Object3D;
  driverDoor?: THREE.Object3D;
  headlightMeshes: THREE.Mesh[];
  brakeLightMeshes: THREE.Mesh[];
  sirenRed?: THREE.Mesh;
  sirenBlue?: THREE.Mesh;
  sirenLightRed?: THREE.PointLight;
  sirenLightBlue?: THREE.PointLight;
  doorOpenAngle: number;
  length: number;
  width: number;
  height: number;
  wheelRadius: number;
  seatOffset?: { x: number; y: number; z: number };
}

// Reusable scratch math objects (zero GC in loop)
const _tmpQuat = new THREE.Quaternion();
const _targetQuat = new THREE.Quaternion();
const _parentWorldQuat = new THREE.Quaternion();
const _bodyWorldQuat = new THREE.Quaternion();
const _bodyWorldQuatInv = new THREE.Quaternion();
const _parentCharQuat = new THREE.Quaternion();
const _parentCharQuatInv = new THREE.Quaternion();
const _localDelta = new THREE.Quaternion();
const _qz = new THREE.Quaternion();
const _axisX = new THREE.Vector3(1, 0, 0);
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();

function normBoneName(s: string): string {
  return s.toLowerCase().replace(/.*\|/, '').replace(/mixamorig:?/g, '').replace(/[^a-z0-9]/g, '');
}

/**
 * Axis-aware character-space bone rotation!
 * Applies rotation around character-space axes (+X left, +Y up, +Z forward) regardless of
 * Mixamo/Blender/Maya bone local axis orientation.
 * Formula: targetLocal = (P^-1 * Q_char * P) * restLocalQuat
 */
function applyCharBoneDelta(
  b: BoneBinding | undefined,
  bodyGroup: THREE.Object3D,
  qChar: THREE.Quaternion,
  alpha: number,
  useCurrentLocal = false,
): void {
  if (!b) return;
  const parent = b.node.parent;
  if (!parent) return;

  bodyGroup.getWorldQuaternion(_bodyWorldQuat);
  _bodyWorldQuatInv.copy(_bodyWorldQuat).invert();
  parent.getWorldQuaternion(_parentWorldQuat);

  // Parent orientation strictly in bodyGroup (character) space
  _parentCharQuat.copy(_bodyWorldQuatInv).multiply(_parentWorldQuat);
  _parentCharQuatInv.copy(_parentCharQuat).invert();

  // Conjugate character-space delta into parent's local frame
  _localDelta.copy(_parentCharQuatInv).multiply(qChar).multiply(_parentCharQuat);
  const baseQ = useCurrentLocal ? b.node.quaternion : b.restQuat;
  _targetQuat.copy(_localDelta).multiply(baseQ);

  b.node.quaternion.slerp(_targetQuat, alpha);
  b.node.updateMatrixWorld(true);
}

function setCharBoneX(b: BoneBinding | undefined, bodyGroup: THREE.Object3D, angleX: number, alpha: number, useCurrent = false): void {
  if (!b) return;
  _tmpQuat.setFromAxisAngle(_axisX, angleX);
  applyCharBoneDelta(b, bodyGroup, _tmpQuat, alpha, useCurrent);
}

function setCharBoneEuler(
  b: BoneBinding | undefined,
  bodyGroup: THREE.Object3D,
  ax: number,
  ay: number,
  az: number,
  alpha: number,
  useCurrent = false,
): void {
  if (!b) return;
  _tmpQuat.setFromAxisAngle(_axisY, ay);
  const qx = _targetQuat.setFromAxisAngle(_axisX, ax);
  _qz.setFromAxisAngle(_axisZ, az);
  // Order: drop/roll Z first, then swing X, then twist Y
  _tmpQuat.multiply(qx).multiply(_qz);
  applyCharBoneDelta(b, bodyGroup, _tmpQuat, alpha, useCurrent);
}

function resetBonePose(b: BoneBinding | undefined, alpha: number): void {
  if (!b) return;
  b.node.quaternion.slerp(b.restQuat, alpha);
  b.node.updateMatrixWorld(true);
}

/**
 * Compute whether a loaded humanoid character is in a T-pose (arms horizontal along ±X).
 */
function detectTPose(bm: HumanoidBoneMap, bodyGroup: THREE.Object3D): boolean {
  const ua = bm.leftUpperArm || bm.rightUpperArm;
  const la = bm.leftUpperArm ? bm.leftLowerArm : bm.rightLowerArm;
  if (!ua || !la) return false;
  bodyGroup.updateMatrixWorld(true);
  ua.node.getWorldPosition(_vA);
  la.node.getWorldPosition(_vB);
  _vB.sub(_vA);
  if (_vB.lengthSq() < 0.0001) return false;
  _vB.normalize();
  // Transform arm vector into bodyGroup space
  bodyGroup.getWorldQuaternion(_bodyWorldQuat);
  _bodyWorldQuatInv.copy(_bodyWorldQuat).invert();
  _vB.applyQuaternion(_bodyWorldQuatInv);
  return Math.abs(_vB.x) > 0.72 && Math.abs(_vB.y) < 0.45;
}

function addContactShadow(parent: THREE.Object3D, tex: THREE.Texture, sx: number, sz: number): void {
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(sx, sz), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.025;
  parent.add(mesh);
}

function countTriangles(obj: THREE.Object3D): number {
  let tris = 0;
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const mesh = child as THREE.Mesh;
      const g = mesh.geometry;
      if (g.index) tris += g.index.count / 3;
      else if (g.attributes.position) tris += g.attributes.position.count / 3;
    }
  });
  return Math.round(tris);
}

/**
 * Scan any GLB hierarchy / SkinnedMesh skeleton for humanoid bone names
 * (Mixamo, ReadyPlayerMe, Blender Rigify, Unreal, Unity, generic names).
 */
function buildHumanoidBoneMap(root: THREE.Object3D): {
  map: HumanoidBoneMap;
  count: number;
  lookup: Map<string, string>;
} {
  const map: HumanoidBoneMap = {};
  const lookup = new Map<string, string>();
  const candidates: THREE.Object3D[] = [];

  root.traverse((obj) => {
    const sk = obj as THREE.SkinnedMesh;
    if (sk.isSkinnedMesh && sk.skeleton) {
      for (const bone of sk.skeleton.bones) {
        if (!candidates.includes(bone)) candidates.push(bone);
      }
    }
    if ((obj as THREE.Bone).isBone && !candidates.includes(obj)) {
      candidates.push(obj);
    }
    if (obj.name && !candidates.includes(obj)) {
      candidates.push(obj);
    }
  });

  const assign = (key: keyof HumanoidBoneMap, node: THREE.Object3D) => {
    if (map[key]) return;
    map[key] = {
      node,
      restQuat: node.quaternion.clone(),
      restPos: node.position.clone(),
    };
  };

  for (const node of candidates) {
    const n = normBoneName(node.name || '');
    if (!n) continue;
    if (!lookup.has(n)) lookup.set(n, node.name);

    // Hips / Pelvis
    if ((n === 'hips' || n === 'pelvis' || n === 'hip' || n.includes('hips')) && !n.includes('left') && !n.includes('right')) {
      assign('hips', node);
    } else if (n === 'spine' || n === 'spine0' || n === 'spine01' || n === 'lowerback') {
      assign('spine', node);
    } else if (n === 'spine2' || n === 'spine1' || n === 'chest' || n === 'upperchest' || n === 'torso') {
      assign('chest', node);
    } else if (n === 'neck' || n === 'neck1') {
      assign('neck', node);
    } else if (n === 'head' && !n.includes('top') && !n.includes('end')) {
      assign('head', node);
    }
    // Arms (Left / Right)
    else if (
      (n.includes('leftarm') || n.includes('leftupperarm') || n.includes('upperarml') || n.includes('luarm') || n.includes('larm')) &&
      !n.includes('fore') && !n.includes('lower') && !n.includes('hand')
    ) {
      assign('leftUpperArm', node);
    } else if (
      (n.includes('rightarm') || n.includes('rightupperarm') || n.includes('upperarmr') || n.includes('ruarm') || n.includes('rarm')) &&
      !n.includes('fore') && !n.includes('lower') && !n.includes('hand')
    ) {
      assign('rightUpperArm', node);
    } else if (n.includes('leftforearm') || n.includes('leftlowerarm') || n.includes('lowerarml') || n.includes('forearml') || n.includes('lforearm')) {
      assign('leftLowerArm', node);
    } else if (n.includes('rightforearm') || n.includes('rightlowerarm') || n.includes('lowerarmr') || n.includes('forearmr') || n.includes('rforearm')) {
      assign('rightLowerArm', node);
    }
    // Legs (Left / Right)
    else if (n.includes('leftupleg') || n.includes('leftthigh') || n.includes('thighl') || n.includes('lupleg') || n.includes('lthigh')) {
      assign('leftUpperLeg', node);
    } else if (n.includes('rightupleg') || n.includes('rightthigh') || n.includes('thighr') || n.includes('rupleg') || n.includes('rthigh')) {
      assign('rightUpperLeg', node);
    } else if (
      n.includes('leftleg') || n.includes('leftcalf') || n.includes('leftshin') || n.includes('shinl') || n.includes('calfl') || n.includes('lcalf')
    ) {
      if (!n.includes('up') && !n.includes('thigh') && !n.includes('foot')) assign('leftLowerLeg', node);
    } else if (
      n.includes('rightleg') || n.includes('rightcalf') || n.includes('rightshin') || n.includes('shinr') || n.includes('calfr') || n.includes('rcalf')
    ) {
      if (!n.includes('up') && !n.includes('thigh') && !n.includes('foot')) assign('rightLowerLeg', node);
    }
  }

  return { map, count: Object.keys(map).length, lookup };
}

/**
 * Extreme High-Poly articulated composite Indian GTA protagonist rig
 * Grounded bottom-center at y = 0, facing +Z.
 */
export function buildHeroCharacter(tex: ProceduralTexturePack, shirtColor = 0x1e293b): CharacterRig {
  const root = new THREE.Group();
  root.name = 'HeroCharacterRoot';

  addContactShadow(root, tex.contactShadow, 1.1, 1.1);

  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xb97b56, roughness: 0.56, metalness: 0.02 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x171412, roughness: 0.85, metalness: 0.04 });
  const jacketMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.58, metalness: 0.14 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.32, metalness: 0.5 });
  const teeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.78, metalness: 0.0 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x263242, roughness: 0.84, metalness: 0.02 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.42, metalness: 0.18 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.18, metalness: 0.94 });
  const glassesMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f172a,
    roughness: 0.06,
    metalness: 0.82,
    clearcoat: 1.0,
  });

  const hips = new THREE.Group();
  hips.position.y = 0.94;
  bodyGroup.add(hips);

  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.155, 0.22, 32), pantsMat);
  pelvis.scale.set(1.12, 1, 0.82);
  pelvis.castShadow = true;
  hips.add(pelvis);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.171, 0.171, 0.045, 32), bootMat);
  belt.position.y = 0.085;
  belt.scale.set(1.12, 1, 0.84);
  hips.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.052, 0.024), accentMat);
  buckle.position.set(0, 0.085, 0.143);
  hips.add(buckle);

  const torso = new THREE.Group();
  torso.position.y = 0.11;
  hips.add(torso);

  const chestProfile = [
    new THREE.Vector2(0.14, 0),
    new THREE.Vector2(0.165, 0.09),
    new THREE.Vector2(0.185, 0.2),
    new THREE.Vector2(0.218, 0.34),
    new THREE.Vector2(0.205, 0.45),
    new THREE.Vector2(0.115, 0.50),
    new THREE.Vector2(0.065, 0.52),
  ];
  const chest = new THREE.Mesh(new THREE.LatheGeometry(chestProfile, 40), jacketMat);
  chest.scale.set(1.1, 1, 0.72);
  chest.castShadow = true;
  chest.receiveShadow = true;
  torso.add(chest);

  const innerTee = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.42, 0.06), teeMat);
  innerTee.position.set(0, 0.25, 0.13);
  torso.add(innerTee);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.027, 20, 36), jacketMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.495, 0.0);
  torso.add(collar);

  const stripeL = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.36, 0.015), accentMat);
  stripeL.position.set(-0.075, 0.26, 0.155);
  torso.add(stripeL);
  const stripeR = stripeL.clone();
  stripeR.position.x = 0.075;
  torso.add(stripeR);

  // Backpack
  const backpack = new THREE.Group();
  const packMain = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.36, 0.13),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.78 }),
  );
  packMain.position.set(0, 0.28, -0.19);
  packMain.castShadow = true;
  backpack.add(packMain);
  const packPocket = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.05), accentMat);
  packPocket.position.set(0, 0.2, -0.26);
  backpack.add(packPocket);
  torso.add(backpack);

  // Parachute
  const parachute = new THREE.Group();
  parachute.visible = false;
  parachute.position.set(0, 0.45, -0.05);
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(2.6, 36, 18, 0, Math.PI * 2, 0, Math.PI * 0.48),
    new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.52, side: THREE.DoubleSide }),
  );
  canopy.scale.set(1.4, 0.65, 0.85);
  canopy.position.set(0, 3.0, 0);
  parachute.add(canopy);
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
  [
    [-2.4, 3.0, -1.0],
    [2.4, 3.0, -1.0],
    [-2.4, 3.0, 1.0],
    [2.4, 3.0, 1.0],
  ].forEach(([x, y, z]) => {
    const curve = new THREE.LineCurve3(new THREE.Vector3(x > 0 ? 0.14 : -0.14, 0, -0.1), new THREE.Vector3(x, y, z));
    parachute.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 2, 0.012, 8, false), lineMat));
  });
  torso.add(parachute);

  // Head
  const head = new THREE.Group();
  head.position.set(0, 0.54, 0.0);
  torso.add(head);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.068, 0.1, 24), skinMat);
  neck.position.y = 0.02;
  head.add(neck);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.118, 36, 28), skinMat);
  skull.scale.set(0.92, 1.08, 1.0);
  skull.position.y = 0.15;
  skull.castShadow = true;
  head.add(skull);

  const hairTop = new THREE.Mesh(
    new THREE.SphereGeometry(0.123, 32, 22, 0, Math.PI * 2, 0, Math.PI * 0.58),
    hairMat,
  );
  hairTop.position.set(0, 0.165, -0.008);
  hairTop.scale.set(0.95, 1.04, 1.02);
  head.add(hairTop);
  const quiff = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.055, 0.095), hairMat);
  quiff.position.set(0, 0.255, 0.055);
  quiff.rotation.x = -0.35;
  head.add(quiff);

  const beard = new THREE.Mesh(
    new THREE.SphereGeometry(0.106, 28, 18, 0, Math.PI * 2, Math.PI * 0.56, Math.PI * 0.36),
    hairMat,
  );
  beard.scale.set(0.91, 1.02, 0.96);
  beard.position.set(0, 0.125, 0.022);
  head.add(beard);

  const lensL = new THREE.Mesh(new THREE.SphereGeometry(0.036, 20, 16), glassesMat);
  lensL.scale.set(1.15, 0.82, 0.35);
  lensL.position.set(-0.042, 0.162, 0.108);
  head.add(lensL);
  const lensR = lensL.clone();
  lensR.position.x = 0.042;
  head.add(lensR);
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.01, 0.012), chromeMat);
  bridge.position.set(0, 0.168, 0.114);
  head.add(bridge);

  const makeArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.255, 0.43, 0);
    torso.add(arm);

    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.072, 24, 18), jacketMat);
    shoulder.castShadow = true;
    arm.add(shoulder);

    const upper = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.046, 0.29, 24), jacketMat);
    upper.position.y = -0.15;
    upper.castShadow = true;
    arm.add(upper);

    const forearm = new THREE.Group();
    forearm.position.y = -0.29;
    arm.add(forearm);

    forearm.add(new THREE.Mesh(new THREE.SphereGeometry(0.044, 18, 14), jacketMat));
    const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.036, 0.26, 24), skinMat);
    lower.position.y = -0.135;
    lower.castShadow = true;
    forearm.add(lower);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.042, 18, 14), skinMat);
    hand.scale.set(0.82, 1.1, 0.72);
    hand.position.y = -0.28;
    forearm.add(hand);

    return { arm, forearm };
  };

  const { arm: leftArm, forearm: leftForearm } = makeArm(-1);
  const { arm: rightArm, forearm: rightForearm } = makeArm(1);

  // Rifle / Carbine
  const weapon = new THREE.Group();
  weapon.position.set(0.0, -0.28, 0.06);
  weapon.rotation.x = Math.PI / 2;
  const gunMat = new THREE.MeshStandardMaterial({ color: 0x181c22, roughness: 0.34, metalness: 0.86 });
  const gunBody = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.09, 0.44), gunMat);
  gunBody.position.z = 0.16;
  gunBody.castShadow = true;
  weapon.add(gunBody);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.28, 16), chromeMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.018, 0.48);
  weapon.add(barrel);
  const mag = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.14, 0.07), gunMat);
  mag.position.set(0, -0.09, 0.24);
  mag.rotation.x = 0.22;
  weapon.add(mag);
  const optic = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.1, 18), accentMat);
  optic.rotation.x = Math.PI / 2;
  optic.position.set(0, 0.068, 0.16);
  weapon.add(optic);

  const muzzleFlash = new THREE.Mesh(
    new THREE.ConeGeometry(0.095, 0.3, 12),
    new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.95 }),
  );
  muzzleFlash.rotation.x = Math.PI / 2;
  muzzleFlash.position.set(0, 0.018, 0.72);
  muzzleFlash.visible = false;
  weapon.add(muzzleFlash);
  weapon.visible = false;
  rightForearm.add(weapon);

  const makeLeg = (side: -1 | 1) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.105, -0.06, 0);
    hips.add(leg);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.062, 0.43, 24), pantsMat);
    thigh.position.y = -0.22;
    thigh.castShadow = true;
    leg.add(thigh);

    const shin = new THREE.Group();
    shin.position.y = -0.43;
    leg.add(shin);

    shin.add(new THREE.Mesh(new THREE.SphereGeometry(0.06, 20, 16), pantsMat));
    const calf = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.044, 0.4, 24), pantsMat);
    calf.position.y = -0.2;
    calf.castShadow = true;
    shin.add(calf);

    const shoeBase = new THREE.Mesh(new THREE.BoxGeometry(0.098, 0.075, 0.22), bootMat);
    shoeBase.position.set(0, -0.42, 0.05);
    shoeBase.castShadow = true;
    shin.add(shoeBase);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.104, 0.025, 0.23), teeMat);
    sole.position.set(0, -0.46, 0.05);
    shin.add(sole);

    return { leg, shin };
  };

  const { leg: leftLeg, shin: leftShin } = makeLeg(-1);
  const { leg: rightLeg, shin: rightShin } = makeLeg(1);

  return {
    root,
    bodyGroup,
    isCustomGLB: false,
    info: {
      name: 'Built-in Saharanpur Hero (Ultra High-Poly)',
      isCustom: false,
      triangles: countTriangles(bodyGroup),
      animations: ['idle', 'walk', 'run', 'sprint', 'jump', 'crouch', 'prone', 'aim', 'fire', 'reload', 'heal', 'throw', 'carry', 'parachute', 'drive'],
      mappedParts: ['hips', 'torso', 'head', 'arms', 'legs', 'weapon', 'backpack', 'parachute'],
      bonesCount: 11,
    },
    hips,
    torso,
    head,
    leftArm,
    rightArm,
    leftForearm,
    rightForearm,
    leftLeg,
    rightLeg,
    leftShin,
    rightShin,
    weapon,
    muzzleFlash,
    backpack,
    parachute,
    actions: {},
    clipSources: {},
    hasEmbeddedClips: false,
    animTime: 0,
    lastState: 'idle',
  };
}

/**
 * Full Animation Updater:
 * 1) Built-in Ultra High-Poly rig -> articulated limb kinematics
 * 2) Custom GLB with matching embedded clips -> AnimationMixer crossfade
 * 3) Custom GLB with bones (Mixamo/RPM/Blender) OR missing clip -> LIVE PROCEDURAL BONE ANIMATION!
 * 4) Static unrigged GLB -> dynamic root bob/stride/lean/crouch/prone fallback
 */
export function updateCharacterAnimation(
  rig: CharacterRig,
  state: CharacterAnimState,
  dt: number,
  speedNorm: number,
  aimPitch: number,
  fireRecoil: number,
  reloadProg: number,
  showWeapon: boolean,
): void {
  rig.animTime += dt;
  const t = rig.animTime;
  const k = 1 - Math.exp(-13 * dt);

  // === Custom GLB Character (Mixamo T-Pose Safe!) ===
  if (rig.isCustomGLB) {
    // 1. Strict clip priority: if an uploaded OR embedded clip matches this state,
    //    let AnimationMixer drive the skeleton cleanly with ZERO competing bone overrides!
    const matchedAction =
      rig.actions[state] ||
      (state === 'sprint' ? rig.actions.run || rig.actions.walk : undefined) ||
      (state === 'run' ? rig.actions.walk : undefined) ||
      (state === 'aim' || state === 'fire' ? rig.actions.idle : undefined);

    if (rig.mixer && matchedAction) {
      if (matchedAction !== rig.activeAction) {
        if (rig.activeAction) rig.activeAction.fadeOut(0.18);
        matchedAction.reset().fadeIn(0.18).play();
        rig.activeAction = matchedAction;
      }
      matchedAction.timeScale =
        state === 'sprint' ? 1.42 : state === 'run' ? 1.15 : state === 'walk' ? 0.9 + speedNorm * 0.35 : 1.0;
      rig.mixer.update(dt);

      // Keep root group grounded & clean when real Mixamo/GLB clip plays
      const bg = rig.bodyGroup;
      bg.position.y = THREE.MathUtils.lerp(bg.position.y, 0, k);
      bg.rotation.x = THREE.MathUtils.lerp(bg.rotation.x, 0, k);
      bg.rotation.z = THREE.MathUtils.lerp(bg.rotation.z, 0, k);
      bg.scale.y = THREE.MathUtils.lerp(bg.scale.y, 1, k);
      rig.lastState = state;
      return;
    }

    // Pause active mixer clip smoothly while playing procedural state fallback
    if (rig.activeAction && !matchedAction) {
      rig.activeAction.fadeOut(0.12);
      rig.activeAction = undefined;
    }

    // 2. Character-Space Axis-Aware Procedural Fallback (T-Pose relaxed arms down!)
    const bm = rig.boneMap;
    const hasBones = bm && Object.keys(bm).length >= 4;
    const bg = rig.bodyGroup;
    const dropZ = rig.isTPose ? 1.38 : 0.14; // Drop horizontal T-pose arms straight down relaxed at sides!

    if (hasBones && bm) {
      bg.updateMatrixWorld(true);

      // Reset torso/head/limbs gradually toward rest before applying parent-to-child chain
      const relaxArm = (side: 'L' | 'R', swingX: number, spreadZ: number, elbowBend: number, twistY = 0) => {
        const ua = side === 'L' ? bm.leftUpperArm : bm.rightUpperArm;
        const la = side === 'L' ? bm.leftLowerArm : bm.rightLowerArm;
        // Drop T-pose arm cleanly around character Z, swing forward/back around character X
        const zAngle = side === 'L' ? -(dropZ - spreadZ) : (dropZ - spreadZ);
        setCharBoneEuler(ua, bg, -swingX, twistY, zAngle, k);
        // Elbow bends strictly FORWARD (-X in right-hand coords with +Z forward, +X left!)
        if (la) {
          resetBonePose(la, k);
          setCharBoneX(la, bg, -Math.max(0.04, elbowBend), k, true);
        }
      };

      const moveLeg = (side: 'L' | 'R', swingX: number, kneeBend: number) => {
        const ul = side === 'L' ? bm.leftUpperLeg : bm.rightUpperLeg;
        const ll = side === 'L' ? bm.leftLowerLeg : bm.rightLowerLeg;
        // Negative X rotates hanging leg FORWARD (+Z)
        setCharBoneX(ul, bg, -swingX, k);
        // Positive X bends knee BACKWARD (-Z)
        if (ll) {
          resetBonePose(ll, k);
          setCharBoneX(ll, bg, Math.max(0, kneeBend), k, true);
        }
      };

      if (state === 'idle') {
        const b = Math.sin(t * 2.1);
        setCharBoneEuler(bm.spine, bg, b * 0.02, 0, 0, k);
        setCharBoneEuler(bm.chest, bg, b * 0.025, 0, 0, k);
        setCharBoneEuler(bm.head, bg, -b * 0.015, Math.sin(t * 0.7) * 0.14, 0, k);
        relaxArm('L', 0.03 + b * 0.025, 0.09, 0.14);
        relaxArm('R', 0.03 - b * 0.025, 0.09, 0.14);
        moveLeg('L', 0, 0.02);
        moveLeg('R', 0, 0.02);
      } else if (state === 'walk' || state === 'run' || state === 'sprint') {
        const freq = state === 'sprint' ? 12.8 : state === 'run' ? 9.4 : 6.4;
        const amp = state === 'sprint' ? 0.85 : state === 'run' ? 0.62 : 0.42;
        const ph = t * freq;
        const s = Math.sin(ph);
        const c = Math.cos(ph);

        setCharBoneEuler(bm.spine, bg, state === 'sprint' ? 0.22 : state === 'run' ? 0.12 : 0.04, s * 0.09, 0, k);
        setCharBoneEuler(bm.chest, bg, 0.03, s * 0.07, 0, k);
        setCharBoneEuler(bm.head, bg, -0.1, -s * 0.06, 0, k);

        moveLeg('L', s * amp, Math.max(0, -c) * amp * 1.15);
        moveLeg('R', -s * amp, Math.max(0, c) * amp * 1.15);

        const armAmp = state === 'sprint' ? 0.78 : state === 'run' ? 0.56 : 0.34;
        const baseElbow = state === 'sprint' ? 1.15 : state === 'run' ? 0.82 : 0.26;
        relaxArm('L', -s * armAmp, 0.12, baseElbow + Math.max(0, -s) * 0.28);
        relaxArm('R', s * armAmp, 0.12, baseElbow + Math.max(0, s) * 0.28);
      } else if (state === 'jump') {
        setCharBoneEuler(bm.spine, bg, 0.14, 0, 0, k);
        setCharBoneEuler(bm.chest, bg, 0.05, 0, 0, k);
        setCharBoneEuler(bm.head, bg, -0.1, 0, 0, k);
        relaxArm('L', 0.65, 0.35, 0.55);
        relaxArm('R', 0.78, 0.35, 0.48);
        moveLeg('L', 0.55, 0.85);
        moveLeg('R', -0.24, 0.52);
      } else if (state === 'parachute') {
        setCharBoneEuler(bm.spine, bg, -0.06, 0, 0, k);
        setCharBoneEuler(bm.head, bg, -0.15, 0, 0, k);
        relaxArm('L', 2.4, 0.55, 0.4);
        relaxArm('R', 2.4, 0.55, 0.4);
        moveLeg('L', -0.14 + Math.sin(t * 2.2) * 0.14, 0.28);
        moveLeg('R', -0.14 + Math.cos(t * 2.2) * 0.14, 0.28);
      } else if (state === 'crouch') {
        const ph = t * 5.4;
        setCharBoneEuler(bm.spine, bg, 0.32, 0, 0, k);
        setCharBoneEuler(bm.head, bg, -0.24, 0, 0, k);
        relaxArm('L', 0.45, 0.18, 0.75);
        relaxArm('R', 0.45, 0.18, 0.75);
        moveLeg('L', 0.82 + Math.sin(ph) * speedNorm * 0.28, 1.15);
        moveLeg('R', 0.72 - Math.sin(ph) * speedNorm * 0.28, 1.05);
      } else if (state === 'prone') {
        setCharBoneEuler(bm.spine, bg, -0.15, 0, 0, k);
        setCharBoneEuler(bm.head, bg, -0.85, 0, 0, k);
        relaxArm('L', 1.35 + Math.sin(t * 4) * speedNorm * 0.3, 0.28, 0.85);
        relaxArm('R', 1.35 - Math.sin(t * 4) * speedNorm * 0.3, 0.28, 0.85);
        moveLeg('L', 0.05, 0.22);
        moveLeg('R', 0.05, 0.22);
      } else if (state === 'aim' || state === 'fire') {
        const rec = state === 'fire' ? fireRecoil * 0.18 : 0;
        setCharBoneEuler(bm.spine, bg, -rec * 0.25, -0.2, 0, k);
        setCharBoneEuler(bm.head, bg, -aimPitch * 0.35, 0.2, 0, k);
        relaxArm('R', 1.38 - aimPitch * 0.55 + rec, 0.05, 0.12);
        relaxArm('L', 1.24 - aimPitch * 0.55 + rec * 0.6, -0.26, 0.42);
        moveLeg('L', 0.14, 0.18);
        moveLeg('R', -0.14, 0.12);
      } else if (state === 'reload') {
        setCharBoneEuler(bm.spine, bg, 0.08, -0.14, 0, k);
        relaxArm('R', 0.92, 0.04, 0.65);
        relaxArm('L', 0.85 + Math.sin(reloadProg * Math.PI * 2) * 0.32, -0.28, 0.85);
      } else if (state === 'carry') {
        setCharBoneEuler(bm.spine, bg, 0.12, 0, 0, k);
        relaxArm('L', 1.15, 0.05, 0.72);
        relaxArm('R', 1.15, 0.05, 0.72);
      }
    }

    // Subtle root height/tilt choreography
    let targetY = 0;
    let targetRotX = 0;
    let targetRotZ = 0;
    let targetScaleY = 1;

    if (state === 'walk' || state === 'run' || state === 'sprint') {
      const freq = state === 'sprint' ? 12.8 : state === 'run' ? 9.4 : 6.4;
      const amp = state === 'sprint' ? 0.075 : state === 'run' ? 0.048 : 0.025;
      targetY = Math.abs(Math.sin(t * freq)) * amp;
      if (!hasBones) {
        targetRotX = state === 'sprint' ? 0.18 : state === 'run' ? 0.1 : 0.05;
        targetRotZ = Math.sin(t * freq) * 0.05;
      }
    } else if (state === 'crouch') {
      targetY = hasBones ? -0.28 : 0;
      targetScaleY = hasBones ? 1 : 0.68;
    } else if (state === 'prone') {
      targetRotX = Math.PI * 0.46;
      targetY = 0.24;
    } else if (state === 'idle' && !hasBones) {
      targetY = Math.sin(t * 2.1) * 0.012;
      targetScaleY = 1 + Math.sin(t * 2.1) * 0.012;
    } else if (state === 'fire') {
      targetRotX = -fireRecoil * 0.08;
    }

    bg.position.y = THREE.MathUtils.lerp(bg.position.y, targetY, k);
    bg.rotation.x = THREE.MathUtils.lerp(bg.rotation.x, targetRotX, k);
    bg.rotation.z = THREE.MathUtils.lerp(bg.rotation.z, targetRotZ, k);
    bg.scale.y = THREE.MathUtils.lerp(bg.scale.y, targetScaleY, k);
    rig.lastState = state;
    return;
  }

  // === Built-in Ultra High-Poly Skeletal Animation ===
  if (
    !rig.hips || !rig.torso || !rig.head ||
    !rig.leftArm || !rig.rightArm || !rig.leftForearm || !rig.rightForearm ||
    !rig.leftLeg || !rig.rightLeg || !rig.leftShin || !rig.rightShin
  ) {
    return;
  }

  if (rig.weapon) rig.weapon.visible = showWeapon || state === 'aim' || state === 'fire' || state === 'reload';
  if (rig.parachute) rig.parachute.visible = state === 'parachute';

  const lerpRot = (obj: THREE.Object3D, x: number, y: number, z: number) => {
    obj.rotation.x = THREE.MathUtils.lerp(obj.rotation.x, x, k);
    obj.rotation.y = THREE.MathUtils.lerp(obj.rotation.y, y, k);
    obj.rotation.z = THREE.MathUtils.lerp(obj.rotation.z, z, k);
  };

  let hipsY = 0.94, hipsRotX = 0, torsoX = 0, torsoY = 0, headX = 0, headY = 0;
  let laX = 0, laZ = 0.12, lfX = -0.18;
  let raX = 0, raZ = -0.12, rfX = -0.18;
  let llX = 0, lsX = 0, rlX = 0, rsX = 0;

  if (state === 'idle') {
    hipsY = 0.94 + Math.sin(t * 2.0) * 0.014;
    torsoX = Math.sin(t * 2.0) * 0.02;
    headY = Math.sin(t * 0.85) * 0.16;
    laX = Math.sin(t * 2.0) * 0.04;
    raX = -Math.sin(t * 2.0) * 0.04;
    if (showWeapon) {
      raX = -0.58; rfX = -0.65; laX = -0.45; lfX = -0.75;
    }
  } else if (state === 'walk' || state === 'run' || state === 'sprint') {
    const freq = state === 'sprint' ? 13.5 : state === 'run' ? 9.8 : 6.8;
    const stride = state === 'sprint' ? 1.05 : state === 'run' ? 0.78 : 0.48;
    const ph = t * freq;
    hipsY = 0.94 + Math.abs(Math.sin(ph)) * (state === 'sprint' ? 0.075 : 0.042);
    torsoX = state === 'sprint' ? 0.24 : state === 'run' ? 0.13 : 0.05;
    torsoY = Math.sin(ph) * 0.11;
    headX = -torsoX * 0.6;
    llX = Math.sin(ph) * stride;
    rlX = Math.sin(ph + Math.PI) * stride;
    lsX = Math.max(0, -Math.sin(ph - 0.5)) * stride * 1.15;
    rsX = Math.max(0, -Math.sin(ph + Math.PI - 0.5)) * stride * 1.15;
    if (showWeapon) {
      raX = -0.75 + Math.sin(ph) * 0.1; rfX = -0.82; laX = -0.65 - Math.sin(ph) * 0.08; lfX = -0.9;
    } else {
      laX = Math.sin(ph + Math.PI) * stride * 0.85;
      raX = Math.sin(ph) * stride * 0.85;
      lfX = -0.35 - Math.max(0, -laX) * 0.6;
      rfX = -0.35 - Math.max(0, -raX) * 0.6;
    }
  } else if (state === 'jump') {
    hipsY = 0.98; torsoX = 0.15; laX = -0.75; raX = -0.9; llX = -0.55; lsX = 0.85; rlX = 0.25; rsX = 0.55;
  } else if (state === 'parachute') {
    hipsY = 1.05; laX = -2.4; laZ = 0.35; lfX = -0.25; raX = -2.4; raZ = -0.35; rfX = -0.25;
    llX = Math.sin(t * 2.5) * 0.14 + 0.15; lsX = 0.35; rlX = Math.cos(t * 2.5) * 0.14 + 0.15; rsX = 0.35;
  } else if (state === 'crouch') {
    const ph = t * 5.8;
    hipsY = 0.62 + (speedNorm > 0.05 ? Math.abs(Math.sin(ph)) * 0.03 : 0);
    torsoX = 0.28; headX = -0.22;
    llX = -0.78 + Math.sin(ph) * speedNorm * 0.35; lsX = 1.15;
    rlX = -0.65 + Math.sin(ph + Math.PI) * speedNorm * 0.35; rsX = 1.05;
    raX = -0.82; rfX = -0.75; laX = -0.6; lfX = -0.8;
  } else if (state === 'prone') {
    const ph = t * 4.2;
    hipsY = 0.22; hipsRotX = Math.PI * 0.48; headX = -1.15; torsoX = -0.15;
    laX = -1.5 + Math.sin(ph) * speedNorm * 0.4; raX = -1.5 + Math.sin(ph + Math.PI) * speedNorm * 0.4;
    lfX = -0.6; rfX = -0.6; llX = Math.sin(ph + Math.PI) * speedNorm * 0.2; rlX = Math.sin(ph) * speedNorm * 0.2;
  } else if (state === 'aim' || state === 'fire') {
    const recoil = state === 'fire' ? fireRecoil * 0.28 : 0;
    hipsY = 0.91; torsoX = 0.06 - recoil * 0.5; torsoY = -0.24; headX = aimPitch * 0.4; headY = 0.22;
    raX = -1.42 + aimPitch * 0.7 - recoil; raZ = 0.1; rfX = -0.18;
    laX = -1.28 + aimPitch * 0.7 - recoil * 0.6; laZ = -0.35; lfX = -0.55;
    llX = -0.15; rlX = 0.18; lsX = 0.22; rsX = 0.15;
  } else if (state === 'reload') {
    hipsY = 0.92; torsoX = 0.14; raX = -1.05; rfX = -0.55;
    laX = -0.8 + Math.sin(reloadProg * Math.PI * 2) * 0.45; lfX = -1.1;
  } else if (state === 'heal') {
    hipsY = 0.72; torsoX = 0.35; laX = -0.95 + Math.sin(t * 7) * 0.15; raX = -0.95 + Math.cos(t * 7) * 0.15;
    llX = -0.55; lsX = 0.9; rlX = -0.45; rsX = 0.85;
  } else if (state === 'throw') {
    hipsY = 0.94; torsoY = 0.4; raX = -2.2; rfX = -0.3; laX = -0.6;
  } else if (state === 'carry') {
    hipsY = 0.88; torsoX = 0.22; laX = -1.25; lfX = -1.15; raX = -1.25; rfX = -1.15;
    const ph = t * 5.2; llX = Math.sin(ph) * speedNorm * 0.4; rlX = Math.sin(ph + Math.PI) * speedNorm * 0.4;
  } else if (state === 'drive') {
    hipsY = 0.56; torsoX = -0.1; laX = -1.15; lfX = -0.7; raX = -1.15; rfX = -0.7;
    llX = -1.35; lsX = 1.25; rlX = -1.35; rsX = 1.25;
  }

  rig.hips.position.y = THREE.MathUtils.lerp(rig.hips.position.y, hipsY, k);
  lerpRot(rig.hips, hipsRotX, 0, 0);
  lerpRot(rig.torso, torsoX, torsoY, 0);
  lerpRot(rig.head, headX, headY, 0);
  lerpRot(rig.leftArm, laX, 0, laZ);
  lerpRot(rig.rightArm, raX, 0, raZ);
  lerpRot(rig.leftForearm, lfX, 0, 0);
  lerpRot(rig.rightForearm, rfX, 0, 0);
  lerpRot(rig.leftLeg, llX, 0, 0);
  lerpRot(rig.rightLeg, rlX, 0, 0);
  lerpRot(rig.leftShin, lsX, 0, 0);
  lerpRot(rig.rightShin, rsX, 0, 0);
}

/**
 * Extreme High-Poly Multi-Part Indian Vehicles with properly centered wheelSpin wrappers
 * so front steering (Y) and wheel spin (X) never orbit or clip above the chassis!
 */
export function buildVehicleMesh(
  kind: VehicleKind,
  tex: ProceduralTexturePack,
  colorOverride?: number,
): VehicleRig {
  const root = new THREE.Group();
  root.name = `Vehicle_${kind}`;

  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);

  const headlights: THREE.Mesh[] = [];
  const brakeLights: THREE.Mesh[] = [];
  const wheels: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Object3D[] = [];
  let steeringWheel: THREE.Object3D | undefined;
  let driverDoor: THREE.Object3D | undefined;
  let sirenRed: THREE.Mesh | undefined;
  let sirenBlue: THREE.Mesh | undefined;
  let sirenLightRed: THREE.PointLight | undefined;
  let sirenLightBlue: THREE.PointLight | undefined;

  const isAuto = kind === 'auto';
  const isBike = kind === 'bike';
  const isBus = kind === 'bus';
  const isSports = kind === 'sports';
  const isPolice = kind === 'police';
  const isSUV = kind === 'suv' || isPolice;

  const length = isBike ? 2.25 : isAuto ? 2.8 : isBus ? 8.6 : isSports ? 4.55 : isSUV ? 4.65 : 4.4;
  const width = isBike ? 0.82 : isAuto ? 1.48 : isBus ? 2.55 : isSports ? 2.04 : 1.98;
  const height = isBike ? 1.22 : isAuto ? 1.82 : isBus ? 3.15 : isSports ? 1.28 : isSUV ? 1.9 : 1.48;
  const wheelR = isBike ? 0.34 : isAuto ? 0.26 : isBus ? 0.52 : isSUV ? 0.41 : isSports ? 0.34 : 0.35;

  addContactShadow(root, tex.contactShadow, width * 1.45, length * 1.24);

  const defaultColor =
    colorOverride ??
    (kind === 'suv'
      ? 0x991b1b
      : kind === 'police'
      ? 0xf8fafc
      : kind === 'sports'
      ? 0xea580c
      : kind === 'auto'
      ? 0x15803d
      : kind === 'bike'
      ? 0x0f172a
      : kind === 'bus'
      ? 0xfff7ed
      : 0xe2e8f0);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: defaultColor,
    roughness: isAuto ? 0.4 : 0.16,
    metalness: isAuto ? 0.2 : 0.78,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.62, metalness: 0.28 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.14, metalness: 0.96 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x14171c, roughness: 0.88, metalness: 0.06 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.18, metalness: 0.94 });
  const caliperMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.3, metalness: 0.5 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f172a,
    roughness: 0.05,
    metalness: 0.24,
    transparent: true,
    opacity: 0.64,
    clearcoat: 1.0,
  });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xfff7d6, emissive: 0xffe49c, emissiveIntensity: 1.9, roughness: 0.1 });
  const brakeMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, emissive: 0xff1e1e, emissiveIntensity: 0.9, roughness: 0.15 });
  const interiorMat = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.82 });

  const makeWheelAssembly = (radius: number, thick: number): { spin: THREE.Group; caliper: THREE.Mesh } => {
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.78, radius * 0.24, 24, 48), tireMat);
    tire.rotation.y = Math.PI / 2;
    tire.castShadow = true;
    spin.add(tire);
    const tread = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, thick * 0.82, 48, 1, true), tireMat);
    tread.rotation.z = Math.PI / 2;
    spin.add(tread);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.58, radius * 0.58, thick * 0.68, 36), rimMat);
    rim.rotation.z = Math.PI / 2;
    spin.add(rim);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.42, radius * 0.42, thick * 0.3, 24), trimMat);
    disc.rotation.z = Math.PI / 2;
    spin.add(disc);
    for (let s = 0; s < 5; s++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(thick * 0.74, radius * 0.08, radius * 0.56), chromeMat);
      spoke.rotation.x = (s / 5) * Math.PI * 2;
      spin.add(spoke);
    }
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.16, radius * 0.16, thick * 0.78, 20),
      new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.22, metalness: 0.88 }),
    );
    hub.rotation.z = Math.PI / 2;
    spin.add(hub);

    const caliper = new THREE.Mesh(new THREE.BoxGeometry(thick * 0.42, radius * 0.24, radius * 0.18), caliperMat);
    caliper.position.set(0, radius * 0.24, -radius * 0.28);
    return { spin, caliper };
  };

  if (isAuto) {
    // === EXACT PHOTO-MATCHED ULTRA-HIGH-POLY BAJAJ RE AUTO-RICKSHAW (UP-11) ===
    const autoGreenMat = new THREE.MeshPhysicalMaterial({
      color: 0x0d9448,
      roughness: 0.19,
      metalness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    const autoYellowMat = new THREE.MeshPhysicalMaterial({
      color: 0xf7b80c,
      roughness: 0.22,
      metalness: 0.12,
      clearcoat: 0.92,
      clearcoatRoughness: 0.1,
    });
    const canvasBlackMat = new THREE.MeshStandardMaterial({
      color: 0x1b1e24,
      roughness: 0.88,
      metalness: 0.05,
    });
    const rubberMat = new THREE.MeshStandardMaterial({
      color: 0x16181c,
      roughness: 0.92,
      metalness: 0.02,
    });
    const amberLensMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xd97706,
      emissiveIntensity: 0.55,
      roughness: 0.18,
      metalness: 0.2,
    });
    const dishRimMat = new THREE.MeshStandardMaterial({
      color: 0xbec5cc,
      roughness: 0.26,
      metalness: 0.86,
    });
    const autoGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xdbeafe,
      roughness: 0.04,
      metalness: 0.08,
      transparent: true,
      opacity: 0.42,
      clearcoat: 1.0,
      side: THREE.DoubleSide,
    });

    // Helper for authentic deep-tread Bajaj dish-rim wheel
    const makeAutoWheel = (radius: number, thick: number): THREE.Group => {
      const spin = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.72, radius * 0.29, 24, 42), rubberMat);
      tire.rotation.y = Math.PI / 2;
      tire.castShadow = true;
      spin.add(tire);
      const tread = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, thick * 0.86, 40, 1, true), rubberMat);
      tread.rotation.z = Math.PI / 2;
      spin.add(tread);
      // Tire tread ribs
      for (let r = 0; r < 14; r++) {
        const rib = new THREE.Mesh(new THREE.BoxGeometry(thick * 0.9, 0.015, 0.022), rubberMat);
        const a = (r / 14) * Math.PI * 2;
        rib.position.set(0, Math.cos(a) * (radius - 0.004), Math.sin(a) * (radius - 0.004));
        rib.rotation.x = a;
        spin.add(rib);
      }
      // Classic grey/silver steel dish rim + hub nut
      const dish = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, thick * 0.62, 28), dishRimMat);
      dish.rotation.z = Math.PI / 2;
      spin.add(dish);
      const innerRecess = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.4, radius * 0.4, thick * 0.68, 24), trimMat);
      innerRecess.rotation.z = Math.PI / 2;
      spin.add(innerRecess);
      const centerCap = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.16, radius * 0.16, thick * 0.78, 18), dishRimMat);
      centerCap.rotation.z = Math.PI / 2;
      spin.add(centerCap);
      return spin;
    };

    // 1. Floorpan chassis & curved emerald-green step sills
    const floorShape = new THREE.Shape();
    floorShape.moveTo(-0.62, -1.18);
    floorShape.lineTo(0.62, -1.18);
    floorShape.lineTo(0.68, 0.72);
    floorShape.quadraticCurveTo(0.64, 1.18, 0, 1.24);
    floorShape.quadraticCurveTo(-0.64, 1.18, -0.68, 0.72);
    floorShape.closePath();
    const floorGeo = new THREE.ExtrudeGeometry(floorShape, {
      depth: 0.12,
      bevelEnabled: true,
      bevelSize: 0.04,
      bevelThickness: 0.04,
      bevelSegments: 5,
    });
    floorGeo.rotateX(Math.PI / 2);
    const floorPan = new THREE.Mesh(floorGeo, autoGreenMat);
    floorPan.position.set(0, 0.36, 0);
    floorPan.castShadow = true;
    floorPan.receiveShadow = true;
    bodyTilt.add(floorPan);

    // Side rubber footstep mats
    [-0.56, 0.56].forEach((sx) => {
      const mat = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.02, 0.62), rubberMat);
      mat.position.set(sx, 0.37, 0.25);
      bodyTilt.add(mat);
    });

    // 2. Curved Glossy Emerald-Green Front Apron (exact smooth Bajaj RE nose curve!)
    const apronProfile = new THREE.Shape();
    apronProfile.moveTo(-0.66, 0.0);
    apronProfile.quadraticCurveTo(-0.68, 0.45, -0.62, 0.84);
    apronProfile.quadraticCurveTo(-0.35, 1.0, 0, 1.02);
    apronProfile.quadraticCurveTo(0.35, 1.0, 0.62, 0.84);
    apronProfile.quadraticCurveTo(0.68, 0.45, 0.66, 0.0);
    apronProfile.closePath();
    const apronCurveGeo = new THREE.CylinderGeometry(0.69, 0.64, 0.68, 36, 1, false, -Math.PI * 0.48, Math.PI * 0.96);
    const apronMesh = new THREE.Mesh(apronCurveGeo, autoGreenMat);
    apronMesh.scale.set(1.0, 1.0, 0.68);
    apronMesh.position.set(0, 0.68, 0.86);
    apronMesh.castShadow = true;
    apronMesh.receiveShadow = true;
    bodyTilt.add(apronMesh);

    // Bottom green lip tucking smoothly toward floorpan
    const apronBottom = new THREE.Mesh(
      new THREE.SphereGeometry(0.66, 30, 14, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.42),
      autoGreenMat,
    );
    apronBottom.scale.set(1.0, 0.22, 0.72);
    apronBottom.position.set(0, 0.36, 0.86);
    bodyTilt.add(apronBottom);

    // Black sculpted vertical nose/fork fairing on center of apron (signature Bajaj detail!)
    const noseFairing = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.46, 0.16), rubberMat);
    noseFairing.position.set(0, 0.76, 1.31);
    noseFairing.rotation.x = -0.18;
    noseFairing.castShadow = true;
    bodyTilt.add(noseFairing);
    const noseRidge = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.36, 0.09), trimMat);
    noseRidge.position.set(0, 0.72, 1.39);
    noseRidge.rotation.x = -0.18;
    bodyTilt.add(noseRidge);

    // 3. Twin Rectangular Chrome-Bezel Headlight + Vertical Amber Indicator Pods (EXACT match!)
    [-0.4, 0.4].forEach((hx) => {
      const podGroup = new THREE.Group();
      podGroup.position.set(hx, 0.8, 1.24);
      podGroup.rotation.y = hx < 0 ? -0.32 : 0.32;

      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), chromeMat);
      bezel.castShadow = true;
      podGroup.add(bezel);
      const recess = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.13, 0.085), trimMat);
      podGroup.add(recess);

      // Inner round projector lamp
      const hlRing = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.04, 20), chromeMat);
      hlRing.rotation.x = Math.PI / 2;
      hlRing.position.set(hx < 0 ? 0.06 : -0.06, 0, 0.032);
      podGroup.add(hlRing);
      const hlLens = new THREE.Mesh(new THREE.CircleGeometry(0.046, 20), headMat);
      hlLens.position.set(hx < 0 ? 0.06 : -0.06, 0, 0.054);
      headlights.push(hlLens);
      podGroup.add(hlLens);

      // Outer vertical amber indicator lens
      const ind = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.105, 0.04), amberLensMat);
      ind.position.set(hx < 0 ? -0.08 : 0.08, 0, 0.032);
      podGroup.add(ind);

      bodyTilt.add(podGroup);
    });

    // Black horizontal rubber waist trim seam dividing green lower apron from yellow upper band
    const waistTrim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.7, 0.7, 0.035, 36, 1, true, -Math.PI * 0.49, Math.PI * 0.98),
      rubberMat,
    );
    waistTrim.scale.set(1.0, 1.0, 0.69);
    waistTrim.position.set(0, 1.02, 0.86);
    bodyTilt.add(waistTrim);

    // 4. Bright Golden-Yellow Upper Windshield Frame & Cowl Band
    const yellowBandGeo = new THREE.CylinderGeometry(0.685, 0.70, 0.16, 36, 1, false, -Math.PI * 0.49, Math.PI * 0.98);
    const yellowBand = new THREE.Mesh(yellowBandGeo, autoYellowMat);
    yellowBand.scale.set(1.0, 1.0, 0.685);
    yellowBand.position.set(0, 1.11, 0.86);
    yellowBand.castShadow = true;
    bodyTilt.add(yellowBand);

    // Left & right slanted yellow windshield A-pillars + top yellow eyebrow bar
    [-0.6, 0.6].forEach((px) => {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.66, 0.11), autoYellowMat);
      pillar.position.set(px, 1.44, 0.92);
      pillar.rotation.x = -0.22;
      pillar.castShadow = true;
      bodyTilt.add(pillar);
    });
    const topYellowHeader = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.11, 0.18), autoYellowMat);
    topYellowHeader.position.set(0, 1.72, 0.85);
    topYellowHeader.castShadow = true;
    bodyTilt.add(topYellowHeader);

    // Curved single-piece windshield glass + thick black rubber gasket frame
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.56, 0.04), autoGlassMat);
    windshield.position.set(0, 1.44, 0.96);
    windshield.rotation.x = -0.22;
    bodyTilt.add(windshield);
    // Gasket strips around windshield
    [[0, 1.69, 0.9, 1.16, 0.036], [0, 1.18, 1.02, 1.16, 0.036]].forEach(([gx, gy, gz, gw, gh]) => {
      const gBar = new THREE.Mesh(new THREE.BoxGeometry(gw, gh, 0.055), rubberMat);
      gBar.position.set(gx, gy, gz);
      gBar.rotation.x = -0.22;
      bodyTilt.add(gBar);
    });
    [-0.56, 0.56].forEach((gx) => {
      const gSide = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.55, 0.055), rubberMat);
      gSide.position.set(gx, 1.44, 0.96);
      gSide.rotation.x = -0.22;
      bodyTilt.add(gSide);
    });

    // Diagonal articulated black windshield wiper blade (EXACT match!)
    const wiperPivot = new THREE.Group();
    wiperPivot.position.set(0.0, 1.2, 1.05);
    wiperPivot.rotation.set(-0.22, 0, -0.68);
    const wiperArm = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.36, 0.018), rubberMat);
    wiperArm.position.y = 0.18;
    wiperPivot.add(wiperArm);
    const wiperBlade = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.44, 0.022), rubberMat);
    wiperBlade.position.set(0.02, 0.28, 0.01);
    wiperPivot.add(wiperBlade);
    bodyTilt.add(wiperPivot);

    // Twin round black side mirrors on curved gooseneck stalks
    [-0.72, 0.72].forEach((mx) => {
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 8), rubberMat);
      stalk.position.set(mx, 1.38, 0.76);
      stalk.rotation.z = mx < 0 ? 0.5 : -0.5;
      bodyTilt.add(stalk);
      const mirHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.082, 0.03, 20), rubberMat);
      mirHousing.rotation.x = Math.PI / 2;
      mirHousing.position.set(mx * 1.1, 1.45, 0.76);
      bodyTilt.add(mirHousing);
    });

    // 5. Rear Cabin Body Tub: Emerald-Green Lower + Golden-Yellow Upper Side Panels & Flared Arches
    const rearLower = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.46, 1.05), autoGreenMat);
    rearLower.position.set(0, 0.58, -0.78);
    rearLower.castShadow = true;
    rearLower.receiveShadow = true;
    bodyTilt.add(rearLower);

    // Rear lower flared green step edge wrapping forward toward passenger doorway
    [-0.64, 0.64].forEach((sx) => {
      const stepWall = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.34, 0.62), autoGreenMat);
      stepWall.position.set(sx, 0.52, -0.14);
      stepWall.castShadow = true;
      bodyTilt.add(stepWall);
      // Curved green rear wheel arch fender flare
      const arch = new THREE.Mesh(
        new THREE.TorusGeometry(wheelR + 0.08, 0.075, 16, 28, Math.PI),
        autoGreenMat,
      );
      arch.rotation.y = Math.PI / 2;
      arch.position.set(sx * 1.06, wheelR + 0.02, -0.82);
      arch.castShadow = true;
      bodyTilt.add(arch);
      // Rear rubber mudflap hanging behind wheel arch
      const rFlap = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.19, 0.025), rubberMat);
      rFlap.position.set(sx * 1.02, wheelR - 0.06, -1.16);
      bodyTilt.add(rFlap);
    });

    // Bright Golden-Yellow Upper Rear Bulkhead & Side Belt Panels
    const rearYellowBack = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.44, 0.14), autoYellowMat);
    rearYellowBack.position.set(0, 1.02, -1.24);
    rearYellowBack.castShadow = true;
    bodyTilt.add(rearYellowBack);
    [-0.64, 0.64].forEach((sx) => {
      const ySide = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.32, 0.94), autoYellowMat);
      ySide.position.set(sx, 0.94, -0.78);
      ySide.castShadow = true;
      bodyTilt.add(ySide);
    });

    // Rear bumper strip + amber tail/corner pods + UP-11 rear number plate
    const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.075, 0.09), rubberMat);
    rearBumper.position.set(0, 0.44, -1.32);
    bodyTilt.add(rearBumper);
    [-0.56, 0.56].forEach((bx) => {
      const tBezel = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.11, 0.06), chromeMat);
      tBezel.position.set(bx, 0.64, -1.32);
      bodyTilt.add(tBezel);
      const tRed = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.065), brakeMat);
      tRed.position.set(bx < 0 ? bx + 0.035 : bx - 0.035, 0.64, -1.322);
      brakeLights.push(tRed);
      bodyTilt.add(tRed);
      const tAmb = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.08, 0.065), amberLensMat);
      tAmb.position.set(bx < 0 ? bx - 0.045 : bx + 0.045, 0.64, -1.322);
      bodyTilt.add(tAmb);
    });
    const autoPlateMat = new THREE.MeshStandardMaterial({ map: tex.plateUP11, roughness: 0.35 });
    const plateR = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.12, 0.025), autoPlateMat);
    plateR.position.set(0, 0.52, -1.33);
    bodyTilt.add(plateR);
    const plateF = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, 0.025), autoPlateMat);
    plateF.position.set(0, 0.48, 1.32);
    bodyTilt.add(plateF);

    // 6. Signature Matte Black Ribbed Canvas Canopy Roof & Wrap-Around Rear Curtains
    const roofLen = 2.08;
    const roofCenterZ = -0.14;
    const canopyMain = new THREE.Mesh(
      new THREE.CylinderGeometry(0.69, 0.72, roofLen, 36, 1, false, 0, Math.PI),
      canvasBlackMat,
    );
    canopyMain.rotation.set(0, Math.PI / 2, Math.PI / 2);
    canopyMain.scale.set(0.24, 1.0, 1.0);
    canopyMain.position.set(0, 1.72, roofCenterZ);
    canopyMain.castShadow = true;
    bodyTilt.add(canopyMain);

    // Subtle canvas structural ribs across roof (matching photo seams!)
    [-0.95, -0.35, 0.25, 0.8].forEach((rz) => {
      const rib = new THREE.Mesh(
        new THREE.TorusGeometry(0.69, 0.018, 10, 28, Math.PI),
        rubberMat,
      );
      rib.scale.set(1.0, 0.26, 1.0);
      rib.position.set(0, 1.72, rz);
      bodyTilt.add(rib);
    });

    // Black rear wrap-around curtain wall with clear rounded-rectangle rear window!
    const backCurtainL = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.72, 0.08), canvasBlackMat);
    backCurtainL.position.set(-0.48, 1.4, -1.24);
    bodyTilt.add(backCurtainL);
    const backCurtainR = backCurtainL.clone();
    backCurtainR.position.x = 0.48;
    bodyTilt.add(backCurtainR);
    const backCurtainTop = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.2, 0.08), canvasBlackMat);
    backCurtainTop.position.set(0, 1.66, -1.24);
    bodyTilt.add(backCurtainTop);
    const backCurtainBot = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.18, 0.08), canvasBlackMat);
    backCurtainBot.position.set(0, 1.15, -1.24);
    bodyTilt.add(backCurtainBot);
    const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.34, 0.04), autoGlassMat);
    rearGlass.position.set(0, 1.4, -1.24);
    bodyTilt.add(rearGlass);

    // Black rear side vinyl curtains behind passenger shoulders
    [-0.65, 0.65].forEach((cx) => {
      const sCurtain = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.68, 0.56), canvasBlackMat);
      sCurtain.position.set(cx, 1.42, -0.96);
      sCurtain.castShadow = true;
      bodyTilt.add(sCurtain);
    });

    // 7. Interior Details (Driver Seat, Partition Rollbar Frame, Passenger Bench, Footrest Grille)
    // Driver cushion + rounded charcoal backrest
    const drvBase = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.1, 0.36), trimMat);
    drvBase.position.set(0, 0.72, 0.22);
    bodyTilt.add(drvBase);
    const drvStand = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.36, 12), rubberMat);
    drvStand.position.set(0, 0.54, 0.22);
    bodyTilt.add(drvStand);
    const drvBack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.32, 0.1), trimMat);
    drvBack.position.set(0, 1.05, 0.02);
    drvBack.castShadow = true;
    bodyTilt.add(drvBack);

    // Passenger bench (golden yellow upright bulkhead + charcoal seat cushion + ribbed footrest)
    const pBackYellow = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.56, 0.12), autoYellowMat);
    pBackYellow.position.set(0, 1.04, -0.98);
    pBackYellow.rotation.x = -0.1;
    bodyTilt.add(pBackYellow);
    const pSeatLower = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.42, 0.44), autoYellowMat);
    pSeatLower.position.set(0, 0.56, -0.78);
    bodyTilt.add(pSeatLower);
    const pCushion = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.12, 0.46), trimMat);
    pCushion.position.set(0, 0.78, -0.72);
    pCushion.castShadow = true;
    bodyTilt.add(pCushion);
    // Dark engine access panel & footrest grille below passenger bench
    const footGrille = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.04), rubberMat);
    footGrille.position.set(0, 0.5, -0.52);
    footGrille.rotation.x = -0.22;
    bodyTilt.add(footGrille);

    // Internal black tubular steel frame / passenger grab rail
    [-0.58, 0.58].forEach((tx) => {
      const vPost = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.05, 10), rubberMat);
      vPost.position.set(tx, 1.2, -0.16);
      bodyTilt.add(vPost);
    });
    const crossGrab = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.16, 10), rubberMat);
    crossGrab.rotation.z = Math.PI / 2;
    crossGrab.position.set(0, 1.06, -0.16);
    bodyTilt.add(crossGrab);

    // Steering handlebar inside cockpit
    const hbar = new THREE.Group();
    hbar.position.set(0, 0.98, 0.66);
    const hTube = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.58, 12), chromeMat);
    hTube.rotation.z = Math.PI / 2;
    hbar.add(hTube);
    [-0.26, 0.26].forEach((gx) => {
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.12, 10), rubberMat);
      grip.rotation.z = Math.PI / 2;
      grip.position.x = gx;
      hbar.add(grip);
    });
    bodyTilt.add(hbar);
    steeringWheel = hbar;

    // 8. Exact Grounded Wheels (OUTSIDE bodyTilt — zero clipping or orbiting!)
    // Front wheel + steering emerald-green mudguard + rubber mudflap mounted together inside fwPivot!
    const fwPivot = new THREE.Group();
    fwPivot.position.set(0, wheelR, 1.08);
    const fwSpin = makeAutoWheel(wheelR, 0.14);
    fwPivot.add(fwSpin);
    // Front fork legs
    [-0.08, 0.08].forEach((fx) => {
      const fLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.42, 10), trimMat);
      fLeg.position.set(fx, 0.22, -0.02);
      fLeg.rotation.x = 0.22;
      fwPivot.add(fLeg);
    });
    // Curved emerald-green front fender hugging tire
    const frontFender = new THREE.Mesh(
      new THREE.TorusGeometry(wheelR + 0.08, 0.085, 16, 28, Math.PI * 0.92),
      autoGreenMat,
    );
    frontFender.rotation.set(0, Math.PI / 2, 0.12);
    frontFender.position.set(0, 0.03, 0);
    frontFender.castShadow = true;
    fwPivot.add(frontFender);
    // Dark front mudflap hanging behind fender
    const frontFlap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.18, 0.025), rubberMat);
    frontFlap.position.set(0, -0.02, -(wheelR + 0.06));
    frontFlap.rotation.x = 0.18;
    fwPivot.add(frontFlap);

    wheels.push(fwSpin);
    frontWheelPivots.push(fwPivot);
    root.add(fwPivot);

    // Rear twin wheels planted directly on root
    [-0.64, 0.64].forEach((x) => {
      const rwHolder = new THREE.Group();
      rwHolder.position.set(x, wheelR, -0.82);
      const rwSpin = makeAutoWheel(wheelR, 0.16);
      rwHolder.add(rwSpin);
      wheels.push(rwSpin);
      root.add(rwHolder);
    });
  } else if (isBike) {
    // === Exact Photo-Matched Royal Enfield Bullet 350 (Gloss Black + Cream/Gold Tank) ===
    const glossBlackMat = new THREE.MeshPhysicalMaterial({
      color: 0x0b0d11,
      roughness: 0.14,
      metalness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    const alloyMat = new THREE.MeshStandardMaterial({ color: 0xd4dae2, roughness: 0.22, metalness: 0.92 });
    const leatherBlackMat = new THREE.MeshStandardMaterial({ color: 0x181a1f, roughness: 0.72, metalness: 0.06 });
    const rubberPadMat = new THREE.MeshStandardMaterial({ color: 0x20232a, roughness: 0.92, metalness: 0.04 });
    const amberPodMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.35,
      roughness: 0.25,
    });

    // Procedural "ROYAL ENFIELD" cream/gold teardrop tank panel decal
    const tankCv = document.createElement('canvas');
    tankCv.width = 256;
    tankCv.height = 128;
    const tCtx = tankCv.getContext('2d');
    if (tCtx) {
      tCtx.fillStyle = '#0b0d11';
      tCtx.fillRect(0, 0, 256, 128);
      tCtx.fillStyle = '#f6f2e8';
      tCtx.strokeStyle = '#d4a63a';
      tCtx.lineWidth = 6;
      tCtx.beginPath();
      tCtx.roundRect(14, 18, 172, 92, 42);
      tCtx.fill();
      tCtx.stroke();
      tCtx.fillStyle = '#b91c1c';
      tCtx.font = 'bold 26px Georgia, serif';
      tCtx.fillText('ROYAL', 36, 58);
      tCtx.fillText('ENFIELD', 36, 86);
    }
    const tankDecalTex = new THREE.CanvasTexture(tankCv);
    tankDecalTex.colorSpace = THREE.SRGBColorSpace;
    const tankPanelMat = new THREE.MeshPhysicalMaterial({ map: tankDecalTex, roughness: 0.2, clearcoat: 0.9 });

    // Helper: authentic wire-spoked Bullet wheel with drilled brake disc
    const makeSpokeWheel = (rad: number, tireW: number) => {
      const spin = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.TorusGeometry(rad - tireW * 0.42, tireW * 0.56, 16, 36), tireMat);
      tire.rotation.y = Math.PI / 2;
      tire.castShadow = true;
      spin.add(tire);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(rad - tireW * 0.72, 0.024, 10, 32), chromeMat);
      rim.rotation.y = Math.PI / 2;
      spin.add(rim);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, tireW * 1.15, 16), alloyMat);
      hub.rotation.z = Math.PI / 2;
      spin.add(hub);
      // 12 chrome radial spokes
      for (let s = 0; s < 12; s++) {
        const ang = (s / 12) * Math.PI * 2;
        const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, (rad - tireW * 0.75) * 1.9, 6), chromeMat);
        spoke.rotation.x = ang;
        spin.add(spoke);
      }
      // Drilled front/rear disc rotor
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.46, rad * 0.46, 0.014, 24), alloyMat);
      disc.rotation.z = Math.PI / 2;
      disc.position.x = tireW * 0.62;
      spin.add(disc);
      return spin;
    };

    // Double-cradle gloss black frame
    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 1.44), glossBlackMat);
    spine.position.set(0, 0.62, 0.02);
    spine.castShadow = true;
    bodyTilt.add(spine);
    [-0.08, 0.08].forEach((fx) => {
      const downtube = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.56, 8), glossBlackMat);
      downtube.position.set(fx, 0.52, 0.44);
      downtube.rotation.x = 0.42;
      bodyTilt.add(downtube);
    });

    // Iconic polished round Bullet 350 crankcase + finned aluminum cylinder head
    const crank = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.27, 22), alloyMat);
    crank.rotation.z = Math.PI / 2;
    crank.position.set(0, 0.4, 0.04);
    crank.castShadow = true;
    bodyTilt.add(crank);
    const gearCase = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.25, 18), alloyMat);
    gearCase.rotation.z = Math.PI / 2;
    gearCase.position.set(0, 0.37, -0.14);
    bodyTilt.add(gearCase);
    const cylCore = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.105, 0.26, 18), glossBlackMat);
    cylCore.position.set(0, 0.58, 0.08);
    bodyTilt.add(cylCore);
    for (let f = 0; f < 9; f++) {
      const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.132, 0.132, 0.013, 18), alloyMat);
      fin.position.set(0, 0.5 + f * 0.025, 0.08);
      bodyTilt.add(fin);
    }
    const headCover = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.125, 0.08, 18), alloyMat);
    headCover.position.set(0, 0.74, 0.08);
    bodyTilt.add(headCover);

    // Battery box + triangular black toolbox with gold "BULLET" emblem
    const battBox = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.22), glossBlackMat);
    battBox.position.set(0, 0.62, -0.22);
    bodyTilt.add(battBox);
    const toolShape = new THREE.Shape();
    toolShape.moveTo(-0.14, 0.08);
    toolShape.lineTo(0.14, 0.08);
    toolShape.lineTo(0.02, -0.16);
    toolShape.closePath();
    const toolGeo = new THREE.ExtrudeGeometry(toolShape, { depth: 0.27, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 4 });
    toolGeo.translate(0, 0, -0.135);
    toolGeo.rotateY(Math.PI / 2);
    const toolbox = new THREE.Mesh(toolGeo, glossBlackMat);
    toolbox.position.set(0, 0.56, -0.44);
    bodyTilt.add(toolbox);
    [-0.158, 0.158].forEach((tx) => {
      const badge = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.045, 0.12), new THREE.MeshStandardMaterial({ color: 0xd9a438, roughness: 0.25, metalness: 0.85 }));
      badge.position.set(tx, 0.57, -0.44);
      bodyTilt.add(badge);
    });

    // Teardrop gloss black fuel tank + cream/gold ROYAL ENFIELD side panels + rubber knee pads
    const tank = new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 18), glossBlackMat);
    tank.scale.set(0.76, 0.64, 1.56);
    tank.position.set(0, 0.9, 0.24);
    tank.castShadow = true;
    bodyTilt.add(tank);
    [-0.175, 0.175].forEach((tx) => {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.16, 0.36), tankPanelMat);
      panel.position.set(tx, 0.91, 0.28);
      bodyTilt.add(panel);
      const kneePad = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.12, 0.22), rubberPadMat);
      kneePad.position.set(tx * 0.97, 0.89, 0.05);
      bodyTilt.add(kneePad);
    });
    const fuelCap = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.028, 16), chromeMat);
    fuelCap.position.set(0, 1.055, 0.34);
    bodyTilt.add(fuelCap);

    // Split black leather rider saddle + raised pillion seat with chrome grab rail
    const riderSeat = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.09, 0.44), leatherBlackMat);
    riderSeat.position.set(0, 0.77, -0.2);
    riderSeat.castShadow = true;
    bodyTilt.add(riderSeat);
    const pillionSeat = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.11, 0.36), leatherBlackMat);
    pillionSeat.position.set(0, 0.8, -0.66);
    pillionSeat.castShadow = true;
    bodyTilt.add(pillionSeat);
    const grabRail = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.014, 10, 22, Math.PI), chromeMat);
    grabRail.rotation.x = Math.PI / 2 - 0.35;
    grabRail.position.set(0, 0.84, -0.84);
    bodyTilt.add(grabRail);

    // Long classic chrome Bullet exhaust silencer on right side + rear swingarm + twin coil shocks
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.048, 1.24, 18), chromeMat);
    exhaust.rotation.x = Math.PI / 2 - 0.04;
    exhaust.position.set(-0.2, 0.29, -0.28);
    exhaust.castShadow = true;
    bodyTilt.add(exhaust);
    const headerPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.46, 12), chromeMat);
    headerPipe.position.set(-0.18, 0.44, 0.28);
    headerPipe.rotation.x = 0.65;
    bodyTilt.add(headerPipe);

    [-0.145, 0.145].forEach((sx) => {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.055, 0.56), glossBlackMat);
      arm.position.set(sx, wheelR + 0.02, -0.48);
      bodyTilt.add(arm);
      const shock = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.36, 14), chromeMat);
      shock.position.set(sx * 1.15, 0.56, -0.56);
      shock.rotation.x = 0.28;
      bodyTilt.add(shock);
    });

    // Gloss black steel rear mudguard + chrome taillight + amber bullet indicators + UP-11 plate
    const rearFender = new THREE.Mesh(new THREE.CylinderGeometry(wheelR + 0.058, wheelR + 0.058, 0.175, 22, 1, true, 0, Math.PI * 0.82), glossBlackMat);
    rearFender.rotation.set(0, Math.PI / 2, Math.PI / 2);
    rearFender.position.set(0, wheelR, -0.78);
    bodyTilt.add(rearFender);
    const tailLight = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.08, 16), brakeMat);
    tailLight.rotation.x = Math.PI / 2;
    tailLight.position.set(0, 0.69, -1.04);
    brakeLights.push(tailLight);
    bodyTilt.add(tailLight);
    [-0.16, 0.16].forEach((ix) => {
      const ind = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), amberPodMat);
      ind.position.set(ix, 0.66, -1.02);
      bodyTilt.add(ind);
    });
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.11, 0.02), new THREE.MeshStandardMaterial({ map: tex.plateUP11, roughness: 0.4 }));
    plate.position.set(0, 0.52, -1.08);
    plate.rotation.x = -0.22;
    bodyTilt.add(plate);

    // Spoked front wheel inside root steerPivot (zero chassis clipping!)
    const frontSteerPivot = new THREE.Group();
    frontSteerPivot.position.set(0, wheelR, 0.78);
    frontSteerPivot.add(makeSpokeWheel(wheelR, 0.11));
    wheels.push(frontSteerPivot.children[0]);
    frontWheelPivots.push(frontSteerPivot);
    root.add(frontSteerPivot);

    // Spoked rear wheel straight in root
    const rwHolder = new THREE.Group();
    rwHolder.position.set(0, wheelR, -0.76);
    const rwSpin = makeSpokeWheel(wheelR, 0.125);
    rwHolder.add(rwSpin);
    wheels.push(rwSpin);
    root.add(rwHolder);

    // Hooded Bullet 350 chrome casquette headlight + black fork shrouds + front mudguard + swept bars
    const forkGroup = new THREE.Group();
    forkGroup.position.set(0, 0.89, 0.54);
    [-0.105, 0.105].forEach((fx) => {
      const upperShroud = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.032, 0.36, 14), glossBlackMat);
      upperShroud.position.set(fx, -0.1, 0.08);
      upperShroud.rotation.x = -0.34;
      forkGroup.add(upperShroud);
      const lowerSlider = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, 0.38, 14), alloyMat);
      lowerSlider.position.set(fx, -0.4, 0.19);
      lowerSlider.rotation.x = -0.34;
      forkGroup.add(lowerSlider);
      const fInd = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 10), amberPodMat);
      fInd.position.set(fx * 1.45, -0.02, 0.14);
      forkGroup.add(fInd);
    });
    const frontFender = new THREE.Mesh(new THREE.CylinderGeometry(wheelR + 0.055, wheelR + 0.055, 0.145, 22, 1, true, 0, Math.PI * 0.72), glossBlackMat);
    frontFender.rotation.set(0, Math.PI / 2, Math.PI / 2 + 0.4);
    frontFender.position.set(0, -0.54, 0.24);
    forkGroup.add(frontFender);
    const hbar = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.8, 16), chromeMat);
    hbar.rotation.z = Math.PI / 2;
    hbar.position.set(0, 0.16, -0.06);
    forkGroup.add(hbar);
    [-0.37, 0.37].forEach((gx) => {
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.14, 12), rubberPadMat);
      grip.rotation.z = Math.PI / 2;
      grip.position.set(gx, 0.16, -0.06);
      forkGroup.add(grip);
      const mirStem = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.16, 8), chromeMat);
      mirStem.position.set(gx * 0.72, 0.25, -0.05);
      forkGroup.add(mirStem);
      const mirHead = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 14), chromeMat);
      mirHead.rotation.x = Math.PI / 2;
      mirHead.position.set(gx * 0.76, 0.33, -0.05);
      forkGroup.add(mirHead);
    });
    const hlShell = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.105, 0.14, 22), glossBlackMat);
    hlShell.rotation.x = Math.PI / 2;
    hlShell.position.set(0, 0.03, 0.2);
    forkGroup.add(hlShell);
    const hlRing = new THREE.Mesh(new THREE.TorusGeometry(0.112, 0.016, 12, 24), chromeMat);
    hlRing.position.set(0, 0.03, 0.27);
    forkGroup.add(hlRing);
    const hlVisor = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.09), chromeMat);
    hlVisor.position.set(0, 0.14, 0.29);
    hlVisor.rotation.x = 0.25;
    forkGroup.add(hlVisor);
    const hlLens = new THREE.Mesh(new THREE.CircleGeometry(0.098, 22), headMat);
    hlLens.position.set(0, 0.03, 0.275);
    headlights.push(hlLens);
    forkGroup.add(hlLens);
    bodyTilt.add(forkGroup);
    steeringWheel = forkGroup;
  } else if (isBus) {
    // === Ultra-Detailed UP Roadways Express Bus (Saharanpur ↔ Delhi/Dehradun) ===
    const redStripeMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.3, metalness: 0.35 });
    const saffronBandMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.34, metalness: 0.25 });

    // Lower body hull
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(width, 2.38, length), paintMat);
    chassis.position.set(0, wheelR + 1.18, 0);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    bodyTilt.add(chassis);

    // Classic UP Roadways red & saffron lower livery bands
    const redBand = new THREE.Mesh(new THREE.BoxGeometry(width + 0.03, 0.56, length + 0.02), redStripeMat);
    redBand.position.set(0, wheelR + 0.42, 0);
    bodyTilt.add(redBand);
    const saffronBand = new THREE.Mesh(new THREE.BoxGeometry(width + 0.04, 0.16, length + 0.03), saffronBandMat);
    saffronBand.position.set(0, wheelR + 0.78, 0);
    bodyTilt.add(saffronBand);

    // Rounded roof cap + AC pods + luggage rack
    const roofCap = new THREE.Mesh(new THREE.BoxGeometry(width - 0.12, 0.22, length - 0.12), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.42 }));
    roofCap.position.set(0, wheelR + 2.46, 0);
    roofCap.castShadow = true;
    bodyTilt.add(roofCap);
    const rack = new THREE.Mesh(new THREE.BoxGeometry(width * 0.82, 0.18, length * 0.62), chromeMat);
    rack.position.set(0, wheelR + 2.66, -0.5);
    bodyTilt.add(rack);
    [-2.0, 1.8].forEach((az) => {
      const ac = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.26, 1.45), creamMatForBus());
      ac.position.set(0, wheelR + 2.68, az);
      bodyTilt.add(ac);
    });
    function creamMatForBus() {
      return new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5 });
    }

    // Panoramic front windshield + destination board (signBoards[14])
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(width - 0.22, 1.18, 0.08), glassMat);
    windshield.position.set(0, wheelR + 1.56, length * 0.5 + 0.01);
    bodyTilt.add(windshield);
    const destBoard = new THREE.Mesh(
      new THREE.BoxGeometry(width * 0.76, 0.36, 0.06),
      new THREE.MeshStandardMaterial({ map: tex.signBoards[14], emissive: 0x331800, emissiveIntensity: 0.45, roughness: 0.3 }),
    );
    destBoard.position.set(0, wheelR + 2.26, length * 0.5 + 0.02);
    bodyTilt.add(destBoard);

    // Side passenger windows (5 bays per side)
    for (let w = 0; w < 5; w++) {
      const wz = -2.85 + w * 1.45;
      [-width * 0.503, width * 0.503].forEach((wx) => {
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.92, 1.18), glassMat);
        win.position.set(wx, wheelR + 1.58, wz);
        bodyTilt.add(win);
      });
    }

    // Rear window & vertical ladder
    const rearWin = new THREE.Mesh(new THREE.BoxGeometry(width - 0.48, 0.86, 0.06), glassMat);
    rearWin.position.set(0, wheelR + 1.62, -length * 0.5 - 0.01);
    bodyTilt.add(rearWin);
    [-0.18, 0.18].forEach((lx) => {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 2.1, 8), ironMatForBus());
      rail.position.set(0.85 + lx, wheelR + 1.45, -length * 0.5 - 0.08);
      bodyTilt.add(rail);
    });
    function ironMatForBus() {
      return new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.78 });
    }

    // Extended bus wing mirrors
    [-width * 0.56, width * 0.56].forEach((mx) => {
      const mir = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.36, 0.12), trimMat);
      mir.position.set(mx, wheelR + 1.62, length * 0.46);
      bodyTilt.add(mir);
    });

    // Headlights & brake lights & UP-11 plates
    [-width * 0.36, width * 0.36].forEach((x) => {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.18, 0.08), headMat);
      hl.position.set(x, wheelR + 0.35, length * 0.5 + 0.03);
      headlights.push(hl);
      bodyTilt.add(hl);
      const bl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.24, 0.06), brakeMat);
      bl.position.set(x, wheelR + 0.42, -length * 0.5 - 0.02);
      brakeLights.push(bl);
      bodyTilt.add(bl);
    });
    const pMat = new THREE.MeshStandardMaterial({ map: tex.plateUP11, roughness: 0.4 });
    const pf = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.15, 0.03), pMat);
    pf.position.set(0, wheelR + 0.18, length * 0.5 + 0.04);
    bodyTilt.add(pf);
    const pr = pf.clone();
    pr.position.z = -length * 0.5 - 0.04;
    bodyTilt.add(pr);

    // 6 heavy coach wheels (2 steerable front + twin rear axles!) outside bodyTilt
    const busWheels: Array<{ x: number; z: number; front: boolean }> = [
      { x: -width * 0.47, z: 2.85, front: true },
      { x: width * 0.47, z: 2.85, front: true },
      { x: -width * 0.47, z: -1.85, front: false },
      { x: width * 0.47, z: -1.85, front: false },
      { x: -width * 0.47, z: -3.05, front: false },
      { x: width * 0.47, z: -3.05, front: false },
    ];
    busWheels.forEach(({ x, z, front }) => {
      const wa = makeWheelAssembly(wheelR, 0.32);
      const sp = new THREE.Group();
      sp.position.set(x, wheelR, z);
      sp.add(wa.spin, wa.caliper);
      root.add(sp);
      wheels.push(wa.spin);
      if (front) frontWheelPivots.push(sp);
    });
  } else {
    const chassisY = wheelR + (isSUV ? 0.26 : 0.16);
    const bodyH = isSUV ? 0.68 : isSports ? 0.46 : 0.52;
    const cabinH = isSUV ? 0.72 : isSports ? 0.44 : 0.54;
    const cabinLen = isSUV ? 2.65 : isSports ? 1.85 : 2.25;
    const cabinZ = isSUV ? -0.35 : -0.18;

    const sideShape = new THREE.Shape();
    const hl = length * 0.5;
    sideShape.moveTo(-hl, 0);
    sideShape.lineTo(hl, 0);
    sideShape.lineTo(hl - 0.08, bodyH * 0.86);
    sideShape.lineTo(hl - 1.15, bodyH);
    sideShape.lineTo(-hl + 0.12, bodyH);
    sideShape.lineTo(-hl, bodyH * 0.76);
    sideShape.closePath();

    const bodyGeo = new THREE.ExtrudeGeometry(sideShape, {
      depth: width - 0.14,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 8,
    });
    bodyGeo.translate(0, 0, -(width - 0.14) / 2);
    bodyGeo.rotateY(Math.PI / 2);

    const lowerBody = new THREE.Mesh(bodyGeo, paintMat);
    lowerBody.position.y = chassisY - bodyH * 0.25;
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    bodyTilt.add(lowerBody);

    if (isPolice) {
      const stripeMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.28, metalness: 0.42 });
      const stripeL = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.18, length * 0.92), stripeMat);
      stripeL.position.set(-width * 0.505, chassisY + 0.18, 0);
      bodyTilt.add(stripeL);
      const stripeR = stripeL.clone();
      stripeR.position.x = width * 0.505;
      bodyTilt.add(stripeR);
    }

    const cabinMat = new THREE.MeshPhysicalMaterial({
      color: isPolice ? 0x0f172a : defaultColor,
      roughness: 0.14,
      metalness: 0.74,
      clearcoat: 1.0,
    });
    const roofMesh = new THREE.Mesh(new THREE.BoxGeometry(width - 0.24, 0.09, cabinLen * 0.84), cabinMat);
    roofMesh.position.set(0, chassisY + bodyH * 0.75 + cabinH, cabinZ - 0.08);
    roofMesh.castShadow = true;
    bodyTilt.add(roofMesh);

    const glassBox = new THREE.Mesh(new THREE.BoxGeometry(width - 0.28, cabinH * 0.88, cabinLen), glassMat);
    glassBox.position.set(0, chassisY + bodyH * 0.75 + cabinH * 0.48, cabinZ);
    bodyTilt.add(glassBox);

    const dash = new THREE.Mesh(new THREE.BoxGeometry(width - 0.38, 0.22, 0.42), interiorMat);
    dash.position.set(0, chassisY + bodyH * 0.75 + 0.16, cabinZ + cabinLen * 0.32);
    bodyTilt.add(dash);

    const swGroup = new THREE.Group();
    swGroup.position.set(0.38, chassisY + bodyH * 0.75 + 0.24, cabinZ + cabinLen * 0.22);
    swGroup.rotation.x = -0.35;
    swGroup.add(new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.024, 16, 32), trimMat));
    swGroup.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.02), chromeMat));
    bodyTilt.add(swGroup);
    steeringWheel = swGroup;

    const doorPivot = new THREE.Group();
    doorPivot.position.set(width * 0.502, chassisY + bodyH * 0.25, cabinZ + cabinLen * 0.36);
    const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(0.055, bodyH * 0.85, 1.02), paintMat);
    doorPanel.position.set(0, 0.05, -0.5);
    doorPivot.add(doorPanel);
    const doorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.16), chromeMat);
    doorHandle.position.set(0.02, 0.16, -0.82);
    doorPivot.add(doorHandle);
    bodyTilt.add(doorPivot);
    driverDoor = doorPivot;

    const grille = new THREE.Mesh(new THREE.BoxGeometry(width * 0.58, bodyH * 0.42, 0.08), chromeMat);
    grille.position.set(0, chassisY + bodyH * 0.28, hl + 0.02);
    bodyTilt.add(grille);

    if (isSUV) {
      const barMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.35, metalness: 0.85 });
      const bBottom = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, width * 0.72, 18), barMat);
      bBottom.rotation.z = Math.PI / 2;
      bBottom.position.set(0, chassisY - 0.05, hl + 0.14);
      bodyTilt.add(bBottom);
      const bTop = bBottom.clone();
      bTop.position.y = chassisY + 0.34;
      bodyTilt.add(bTop);
      [-0.44, 0.44].forEach((x) => {
        const vBar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.42, 16), barMat);
        vBar.position.set(x, chassisY + 0.15, hl + 0.14);
        bodyTilt.add(vBar);
      });
      const rack = new THREE.Mesh(new THREE.BoxGeometry(width * 0.72, 0.08, 1.8), barMat);
      rack.position.set(0, chassisY + bodyH * 0.75 + cabinH + 0.09, cabinZ - 0.12);
      bodyTilt.add(rack);
      const spare = makeWheelAssembly(0.35, 0.22).spin;
      spare.rotation.y = Math.PI / 2;
      spare.position.set(0, chassisY + bodyH * 0.45, -hl - 0.14);
      bodyTilt.add(spare);
    }

    if (isSports) {
      // === Exact Photo-Matched Supercar Aero Kit (Carbon Splitter, Side Blades, LED DRLs, GT Wing) ===
      const carbonMat = new THREE.MeshStandardMaterial({ color: 0x0f1218, roughness: 0.28, metalness: 0.65 });
      const goldCrestMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.2, metalness: 0.9 });
      // Aggressive front carbon splitter + dual angular intake vents
      const splitter = new THREE.Mesh(new THREE.BoxGeometry(width + 0.08, 0.055, 0.42), carbonMat);
      splitter.position.set(0, chassisY - 0.12, hl + 0.04);
      bodyTilt.add(splitter);
      [-width * 0.31, width * 0.31].forEach((vx) => {
        const intake = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.24, 0.12), carbonMat);
        intake.position.set(vx, chassisY + 0.04, hl + 0.02);
        intake.rotation.y = vx > 0 ? -0.18 : 0.18;
        bodyTilt.add(intake);
      });
      // Sculpted hood aero vents
      [-0.28, 0.28].forEach((hx) => {
        const hVent = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.03, 0.72), carbonMat);
        hVent.position.set(hx, chassisY + bodyH * 0.78, hl - 0.72);
        hVent.rotation.x = 0.14;
        bodyTilt.add(hVent);
      });
      // Gold nose crest badge
      const crest = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.04, 0.02, 6), goldCrestMat);
      crest.position.set(0, chassisY + bodyH * 0.68, hl - 0.16);
      crest.rotation.x = 0.35;
      bodyTilt.add(crest);
      // Dramatic carbon side aero skirts + rear quarter intakes
      [-width * 0.505, width * 0.505].forEach((sx) => {
        const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, length * 0.52), carbonMat);
        skirt.position.set(sx, chassisY - 0.09, 0);
        bodyTilt.add(skirt);
        const sideScoop = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.36, 0.72), carbonMat);
        sideScoop.position.set(sx, chassisY + bodyH * 0.55, -0.78);
        bodyTilt.add(sideScoop);
      });
      // High-downforce carbon GT rear wing spoiler on twin struts
      const wing = new THREE.Mesh(new THREE.BoxGeometry(width * 0.98, 0.048, 0.38), carbonMat);
      wing.position.set(0, chassisY + bodyH * 0.8 + 0.3, -hl + 0.18);
      wing.rotation.x = 0.18;
      wing.castShadow = true;
      bodyTilt.add(wing);
      [-width * 0.49, width * 0.49].forEach((ex) => {
        const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.16, 0.44), carbonMat);
        endplate.position.set(ex, chassisY + bodyH * 0.8 + 0.3, -hl + 0.18);
        bodyTilt.add(endplate);
      });
      [-0.55, 0.55].forEach((x) => {
        const strut = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.32, 0.18), carbonMat);
        strut.position.set(x, chassisY + bodyH * 0.8 + 0.13, -hl + 0.18);
        bodyTilt.add(strut);
      });
    }

    if (isPolice) {
      const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.07, 0.24), trimMat);
      barBase.position.set(0, chassisY + bodyH * 0.75 + cabinH + 0.13, cabinZ + 0.25);
      bodyTilt.add(barBase);
      sirenRed = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.11, 0.2),
        new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xff0000, emissiveIntensity: 2.5 }),
      );
      sirenRed.position.set(-0.34, chassisY + bodyH * 0.75 + cabinH + 0.2, cabinZ + 0.25);
      bodyTilt.add(sirenRed);
      sirenBlue = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.11, 0.2),
        new THREE.MeshStandardMaterial({ color: 0x3b82f6, emissive: 0x1d4ed8, emissiveIntensity: 2.5 }),
      );
      sirenBlue.position.set(0.34, chassisY + bodyH * 0.75 + cabinH + 0.2, cabinZ + 0.25);
      bodyTilt.add(sirenBlue);
      sirenLightRed = new THREE.PointLight(0xff2222, 0, 14);
      sirenLightRed.position.set(-0.5, chassisY + 2.0, cabinZ + 0.25);
      bodyTilt.add(sirenLightRed);
      sirenLightBlue = new THREE.PointLight(0x2266ff, 0, 14);
      sirenLightBlue.position.set(0.5, chassisY + 2.0, cabinZ + 0.25);
      bodyTilt.add(sirenLightBlue);
    }

    [-width * 0.36, width * 0.36].forEach((x) => {
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.08), headMat);
      h.position.set(x, chassisY + bodyH * 0.32, hl + 0.02);
      headlights.push(h);
      bodyTilt.add(h);
    });

    [-width * 0.36, width * 0.36].forEach((x) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 0.07), brakeMat);
      b.position.set(x, chassisY + bodyH * 0.36, -hl - 0.01);
      brakeLights.push(b);
      bodyTilt.add(b);
    });

    [-width * 0.54, width * 0.54].forEach((x) => {
      const mir = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.12), paintMat);
      mir.position.set(x, chassisY + bodyH * 0.8 + 0.08, cabinZ + cabinLen * 0.36);
      bodyTilt.add(mir);
    });

    const pMat = new THREE.MeshStandardMaterial({ map: isPolice ? tex.platePolice : tex.plateUP11, roughness: 0.4 });
    const plateF = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.13, 0.02), pMat);
    plateF.position.set(0, chassisY - 0.02, hl + 0.055);
    bodyTilt.add(plateF);
    const plateR = plateF.clone();
    plateR.position.z = -hl - 0.055;
    bodyTilt.add(plateR);

    [-0.42, 0.42].forEach((x) => {
      const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.22, 20), chromeMat);
      ex.rotation.x = Math.PI / 2;
      ex.position.set(x, chassisY - 0.14, -hl - 0.06);
      bodyTilt.add(ex);
    });

    // Attach 4 wheels straight to root so chassis bodyTilt pitch/roll simulates real sprung suspension!
    const axleZ = length * 0.31;
    const trackX = width * 0.49;
    [
      { x: -trackX, z: axleZ, front: true },
      { x: trackX, z: axleZ, front: true },
      { x: -trackX, z: -axleZ, front: false },
      { x: trackX, z: -axleZ, front: false },
    ].forEach(({ x, z, front }) => {
      const wa = makeWheelAssembly(wheelR, isSUV ? 0.28 : 0.24);
      const steerPivot = new THREE.Group();
      steerPivot.position.set(x, wheelR, z);
      steerPivot.add(wa.spin, wa.caliper);
      root.add(steerPivot);
      wheels.push(wa.spin);
      if (front) frontWheelPivots.push(steerPivot);
    });
  }

  return {
    root,
    bodyTilt,
    isCustomGLB: false,
    info: {
      name:
        kind === 'suv'
          ? 'UP-11 Scorpio Beast (Ultra High-Poly)'
          : kind === 'police'
          ? 'UP Police Interceptor SUV'
          : kind === 'sports'
          ? 'Candy Red Supercar V10'
          : kind === 'auto'
          ? 'UP-11 Bajaj RE Auto'
          : kind === 'bike'
          ? 'Royal Enfield Bullet 350'
          : kind === 'bus'
          ? 'UP Roadways Express Bus'
          : 'Stealth Black Hypercar',
      isCustom: false,
      triangles: countTriangles(root),
      animations: ['wheels_spin', 'ackermann_steer', 'suspension', 'body_roll', 'door_swing', 'lights'],
      mappedParts: ['chassis', 'wheels', 'steeringWheel', 'driverDoor', 'headlights', 'brakeLights'],
      wheelCount: wheels.length,
    },
    kind,
    wheels,
    frontWheelPivots,
    steeringWheel,
    driverDoor,
    headlightMeshes: headlights,
    brakeLightMeshes: brakeLights,
    sirenRed,
    sirenBlue,
    sirenLightRed,
    sirenLightBlue,
    doorOpenAngle: 0,
    length,
    width,
    height,
    wheelRadius: wheelR,
    seatOffset: isBike
      ? { x: 0, y: 0.72, z: -0.22 }
      : isAuto
      ? { x: 0, y: 0.56, z: 0.25 }
      : isBus
      ? { x: 0.72, y: 1.05, z: 2.35 }
      : isSports
      ? { x: 0.38, y: 0.34, z: -0.08 }
      : { x: 0.38, y: 0.62, z: -0.1 },
  };
}

export function buildNPCMesh(shirtHex: number, pantsHex: number): {
  group: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
} {
  const group = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xb67a56, roughness: 0.65 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: shirtHex, roughness: 0.78 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: pantsHex, roughness: 0.85 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x171412, roughness: 0.88 });

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.16, 0.56, 14), shirtMat);
  torso.position.y = 1.18;
  torso.castShadow = true;
  group.add(torso);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 14), skinMat);
  head.position.y = 1.62;
  head.castShadow = true;
  group.add(head);

  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
  hair.position.y = 1.64;
  group.add(hair);

  const legGeo = new THREE.CylinderGeometry(0.06, 0.05, 0.84, 12);
  legGeo.translate(0, -0.42, 0);
  const leftLeg = new THREE.Mesh(legGeo, pantsMat);
  leftLeg.position.set(-0.09, 0.9, 0);
  leftLeg.castShadow = true;
  group.add(leftLeg);
  const rightLeg = new THREE.Mesh(legGeo, pantsMat);
  rightLeg.position.set(0.09, 0.9, 0);
  rightLeg.castShadow = true;
  group.add(rightLeg);

  const armGeo = new THREE.CylinderGeometry(0.042, 0.036, 0.54, 12);
  armGeo.translate(0, -0.27, 0);
  const leftArm = new THREE.Mesh(armGeo, skinMat);
  leftArm.position.set(-0.22, 1.4, 0);
  group.add(leftArm);
  const rightArm = new THREE.Mesh(armGeo, skinMat);
  rightArm.position.set(0.22, 1.4, 0);
  group.add(rightArm);

  return { group, leftLeg, rightLeg, leftArm, rightArm };
}

/**
 * Load user-supplied .GLB / .GLTF / .FBX (Mixamo Binary!) as Custom Character Rig
 * Auto-normalizes cm/m units to 1.78m height, auto-maps embedded clips, AND builds
 * HumanoidBoneMap + T-Pose detection for character-space animations and Mixamo clip retargeting!
 */
export async function loadCustomCharacterGLB(file: File, tex: ProceduralTexturePack): Promise<CharacterRig> {
  const url = URL.createObjectURL(file);
  const isFBX = file.name.toLowerCase().endsWith('.fbx');
  try {
    let model: THREE.Object3D;
    let animations: THREE.AnimationClip[];

    if (isFBX) {
      const fbx = await new FBXLoader().loadAsync(url);
      model = fbx;
      animations = fbx.animations || [];
    } else {
      const gltf = await new GLTFLoader().loadAsync(url);
      model = gltf.scene;
      animations = gltf.animations || [];
    }

    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const scale = 1.78 / Math.max(0.001, size.y);
    model.scale.setScalar(scale);

    box.setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    model.position.x -= center.x;
    model.position.z -= center.z;
    model.position.y -= box.min.y;

    model.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        // Fix common Mixamo FBX material quirks (SRGB albedo + clean alpha cards)
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const std = m as THREE.MeshStandardMaterial;
          if (std && std.map) std.map.colorSpace = THREE.SRGBColorSpace;
          if (std && std.transparent && std.opacity >= 0.99 && !std.alphaMap) {
            std.transparent = false;
          }
        }
      }
    });

    const root = new THREE.Group();
    addContactShadow(root, tex.contactShadow, 1.05, 1.05);
    const bodyGroup = new THREE.Group();
    bodyGroup.add(model);
    root.add(bodyGroup);

    const { map: boneMap, count: bonesCount, lookup: boneLookup } = buildHumanoidBoneMap(model);
    const isTPose = detectTPose(boneMap, bodyGroup);
    const mixer = new THREE.AnimationMixer(model);
    const actions: Partial<Record<CharacterAnimState, THREE.AnimationAction>> = {};
    const clipSources: Partial<Record<CharacterAnimState, AnimClipSource>> = {};
    const clipNames: string[] = [];

    const guessSlot = (raw: string): CharacterAnimState | null => {
      const lower = raw.toLowerCase();
      if (lower.includes('idle') || lower.includes('stand') || lower.includes('breath')) return 'idle';
      if (lower.includes('sprint') || lower.includes('fast')) return 'sprint';
      if (lower.includes('run') || lower.includes('jog')) return 'run';
      if (lower.includes('walk') || lower.includes('locomotion')) return 'walk';
      if (lower.includes('jump') || lower.includes('air') || lower.includes('fall')) return 'jump';
      if (lower.includes('crouch') || lower.includes('sneak') || lower.includes('duck')) return 'crouch';
      if (lower.includes('prone') || lower.includes('crawl') || lower.includes('lie')) return 'prone';
      if (lower.includes('aim') || lower.includes('rifle')) return 'aim';
      if (lower.includes('fire') || lower.includes('shoot') || lower.includes('attack')) return 'fire';
      if (lower.includes('reload')) return 'reload';
      if (lower.includes('drive') || lower.includes('sit')) return 'drive';
      if (lower.includes('carry') || lower.includes('lift')) return 'carry';
      if (lower.includes('parachute') || lower.includes('glide')) return 'parachute';
      return null;
    };

    if (animations.length > 0) {
      for (const clip of animations) {
        clipNames.push(clip.name);
        const slot = guessSlot(`${file.name} ${clip.name}`);
        if (slot) {
          const act = mixer.clipAction(clip);
          actions[slot] = act;
          clipSources[slot] = 'embedded';
        }
      }
      if (!actions.idle && animations[0]) {
        const act = mixer.clipAction(animations[0]);
        actions.idle = act;
        clipSources.idle = 'embedded';
      }
      actions.idle?.play();
    }

    const mappedKeys = [...Object.keys(actions)];
    return {
      root,
      bodyGroup,
      modelRoot: model,
      isCustomGLB: true,
      info: {
        name: file.name,
        isCustom: true,
        triangles: countTriangles(model),
        animations: clipNames.length > 0 ? clipNames : ['auto-tpose-procedural'],
        mappedParts: mappedKeys.length > 0 ? mappedKeys : Object.keys(boneMap),
        bonesCount,
        isTPose,
        facingOffsetDeg: 0,
        clipSources,
      },
      mixer,
      actions,
      clipSources,
      activeAction: actions.idle,
      boneMap,
      boneLookup,
      isTPose,
      facingOffsetDeg: 0,
      hasEmbeddedClips: clipNames.length > 0,
      animTime: 0,
      lastState: 'idle',
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function guessAnimationSlotFromName(name: string): CharacterAnimState {
  const lower = name.toLowerCase();
  if (lower.includes('idle') || lower.includes('stand') || lower.includes('breath')) return 'idle';
  if (lower.includes('sprint') || lower.includes('fast')) return 'sprint';
  if (lower.includes('run') || lower.includes('jog')) return 'run';
  if (lower.includes('walk') || lower.includes('locomotion') || lower.includes('strut')) return 'walk';
  if (lower.includes('jump') || lower.includes('hop') || lower.includes('leap')) return 'jump';
  if (lower.includes('crouch') || lower.includes('sneak') || lower.includes('duck')) return 'crouch';
  if (lower.includes('prone') || lower.includes('crawl') || lower.includes('lie')) return 'prone';
  if (lower.includes('aim') || lower.includes('rifle')) return 'aim';
  if (lower.includes('fire') || lower.includes('shoot') || lower.includes('gun')) return 'fire';
  if (lower.includes('reload')) return 'reload';
  if (lower.includes('drive') || lower.includes('sit')) return 'drive';
  if (lower.includes('carry') || lower.includes('lift') || lower.includes('box')) return 'carry';
  if (lower.includes('parachute') || lower.includes('glide') || lower.includes('fall')) return 'parachute';
  return 'walk';
}

/**
 * Load a separate Mixamo animation clip (.FBX binary, .GLB, or .GLTF, with or without skin),
 * retarget its track names onto the active character's skeleton, strip horizontal
 * root motion drift on hips (converting cm <-> m cleanly), and bind it into the target slot.
 */
export async function loadCustomAnimationClipGLB(
  rig: CharacterRig,
  file: File,
  targetSlot?: CharacterAnimState,
): Promise<{ slot: CharacterAnimState; clipName: string; matchedTracks: number }> {
  if (!rig.isCustomGLB || !rig.mixer || !rig.boneLookup) {
    throw new Error('Upload your Mixamo character (.FBX / .GLB) first before adding animation clips.');
  }
  const url = URL.createObjectURL(file);
  const isFBX = file.name.toLowerCase().endsWith('.fbx');
  try {
    let rawClip: THREE.AnimationClip | undefined;
    if (isFBX) {
      const fbx = await new FBXLoader().loadAsync(url);
      rawClip = fbx.animations?.[0];
    } else {
      const gltf = await new GLTFLoader().loadAsync(url);
      rawClip = gltf.animations?.[0];
    }
    if (!rawClip) {
      throw new Error(`No animation clip found inside ${file.name}`);
    }

    const slot = targetSlot || guessAnimationSlotFromName(file.name + ' ' + rawClip.name);
    const retargetedTracks: THREE.KeyframeTrack[] = [];
    const targetHipsPos = rig.boneMap?.hips?.restPos;
    const hipsNodeName = rig.boneMap?.hips?.node.name;

    for (const tr of rawClip.tracks) {
      const dotIdx = tr.name.lastIndexOf('.');
      if (dotIdx < 0) continue;
      const rawNode = tr.name.slice(0, dotIdx);
      const prop = tr.name.slice(dotIdx + 1); // 'quaternion' | 'position' | 'scale'
      const norm = normBoneName(rawNode);
      const matchedName = rig.boneLookup.get(norm);
      if (!matchedName) continue;

      // Never allow non-hip position/scale tracks to stretch mismatched bone lengths
      if (prop === 'scale') continue;
      if (prop === 'position') {
        if (matchedName !== hipsNodeName || !targetHipsPos) continue;
        // Strip horizontal X/Z root drift while preserving vertical Y bounce cleanly!
        const cloned = tr.clone() as THREE.VectorKeyframeTrack;
        cloned.name = `${matchedName}.position`;
        const vals = cloned.values;
        const srcBaseY = vals.length >= 2 ? vals[1] : 1;
        const scaleY = srcBaseY > 0.05 ? targetHipsPos.y / srcBaseY : 1;
        for (let i = 0; i < vals.length; i += 3) {
          vals[i] = targetHipsPos.x;
          vals[i + 1] = vals[i + 1] * scaleY;
          vals[i + 2] = targetHipsPos.z;
        }
        retargetedTracks.push(cloned);
        continue;
      }

      if (prop === 'quaternion') {
        const cloned = tr.clone();
        cloned.name = `${matchedName}.quaternion`;
        retargetedTracks.push(cloned);
      }
    }

    if (retargetedTracks.length === 0) {
      throw new Error(`Bone names in ${file.name} did not match the active character skeleton.`);
    }

    const retargetedClip = new THREE.AnimationClip(`mixamo_${slot}_${rawClip.name}`, rawClip.duration, retargetedTracks);
    const prevAction = rig.actions[slot];
    if (prevAction) {
      prevAction.stop();
      if (rig.activeAction === prevAction) rig.activeAction = undefined;
    }

    const newAction = rig.mixer.clipAction(retargetedClip);
    if (slot === 'jump') {
      newAction.setLoop(THREE.LoopOnce, 1);
      newAction.clampWhenFinished = true;
    }
    rig.actions[slot] = newAction;
    rig.clipSources[slot] = 'uploaded';
    rig.info.clipSources = { ...rig.clipSources };
    rig.info.mappedParts = [...Object.keys(rig.actions)];
    rig.info.animations = Object.entries(rig.clipSources).map(([k, v]) => `${k}:${v}`);

    if (slot === 'idle' && rig.lastState === 'idle') {
      newAction.reset().play();
      rig.activeAction = newAction;
    }

    return { slot, clipName: rawClip.name, matchedTracks: retargetedTracks.length };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function clearCustomAnimationClip(rig: CharacterRig, slot: CharacterAnimState): void {
  const act = rig.actions[slot];
  if (act) {
    act.stop();
    if (rig.activeAction === act) rig.activeAction = undefined;
    delete rig.actions[slot];
  }
  delete rig.clipSources[slot];
  rig.info.clipSources = { ...rig.clipSources };
  rig.info.mappedParts = Object.keys(rig.actions);
}

export function setCharacterFacingOffset(rig: CharacterRig, deg: number): void {
  rig.facingOffsetDeg = deg;
  rig.info.facingOffsetDeg = deg;
  if (rig.modelRoot) {
    rig.modelRoot.rotation.y = THREE.MathUtils.degToRad(deg);
  }
}

/**
 * Load user-supplied .FBX / .GLB / .GLTF as Custom Vehicle Rig for any category:
 * 'car' | 'bike' | 'auto' | 'bus'.
 * Features 2-stage smart wheel detection (named nodes + geometric circular lower-wheel fallback)
 * and re-centers EVERY detected wheel inside (steerPivot -> wheelSpin) OUTSIDE bodyTilt
 * so wheels spin cleanly around their exact axle with zero clipping or roof-orbiting glitches!
 */
export async function loadCustomVehicleGLB(
  file: File,
  tex: ProceduralTexturePack,
  category: VehicleCategory = 'car',
): Promise<VehicleRig> {
  const url = URL.createObjectURL(file);
  const isFBX = file.name.toLowerCase().endsWith('.fbx');
  try {
    let model: THREE.Object3D;
    if (isFBX) {
      model = await new FBXLoader().loadAsync(url);
    } else {
      const gltf = await new GLTFLoader().loadAsync(url);
      model = gltf.scene;
    }

    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    if (size.x > size.z * 1.15) {
      model.rotation.y = Math.PI / 2;
      box.setFromObject(model);
      box.getSize(size);
    }

    const targetLen =
      category === 'bike' ? 2.25 : category === 'auto' ? 3.05 : category === 'bus' ? 8.6 : 4.45;
    const scale = targetLen / Math.max(0.001, size.z);
    model.scale.setScalar(scale);

    box.setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    const finalSize = box.getSize(new THREE.Vector3());
    model.position.x -= center.x;
    model.position.z -= center.z;
    model.position.y -= box.min.y;
    model.updateMatrixWorld(true);

    const root = new THREE.Group();
    addContactShadow(root, tex.contactShadow, finalSize.x * 1.38, finalSize.z * 1.24);
    const bodyTilt = new THREE.Group();
    bodyTilt.add(model);
    root.add(bodyTilt);
    root.updateMatrixWorld(true);

    const wheelCandidates: THREE.Object3D[] = [];
    const fallbackLeafMeshes: THREE.Mesh[] = [];
    let steeringWheel: THREE.Object3D | undefined;
    let driverDoor: THREE.Object3D | undefined;
    const mappedParts: string[] = [];

    const isExcludedName = (name: string) => {
      const n = name.toLowerCase();
      return (
        n.includes('steer') || n.includes('spare') || n.includes('fender') || n.includes('arch') ||
        n.includes('caliper') || n.includes('brake') || n.includes('bumper') || n.includes('chassis') ||
        n.includes('body') || n.includes('hood') || n.includes('roof') || n.includes('glass') || n.includes('window') ||
        n.includes('seat') || n.includes('exhaust') || n.includes('handle')
      );
    };

    const isWheelName = (name: string) => {
      const n = name.toLowerCase();
      if (isExcludedName(n)) return false;
      return (
        n.includes('wheel') || n.includes('tire') || n.includes('tyre') ||
        n.includes('rim') || n.includes('alloy') ||
        /(^|[^a-z])(fl|fr|rl|rr)([^a-z]|$)/.test(n)
      );
    };

    model.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        // Fix common FBX vehicle material quirks
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          const std = m as THREE.MeshStandardMaterial;
          if (std && std.map) std.map.colorSpace = THREE.SRGBColorSpace;
          if (std && std.transparent && std.opacity >= 0.99 && !std.alphaMap) std.transparent = false;
        }
        if (!isExcludedName(mesh.name || '')) {
          fallbackLeafMeshes.push(mesh);
        }
      }
      const n = (child.name || '').toLowerCase();
      if (isWheelName(n)) {
        wheelCandidates.push(child);
      }
      if (!steeringWheel && (n.includes('steer') || (category === 'bike' && n.includes('handle')))) {
        steeringWheel = child;
        mappedParts.push(`steer:${child.name}`);
      }
      if (!driverDoor && n.includes('door') && (n.includes('front') || n.includes('left') || n.includes('right') || n.includes('driver'))) {
        driverDoor = child;
        mappedParts.push(`door:${child.name}`);
      }
    });

    // Keep only top-most candidate nodes so child rims/tires move together with their wheel group
    let topWheels = wheelCandidates.filter((cand) => {
      let p = cand.parent;
      while (p && p !== model) {
        if (wheelCandidates.includes(p)) return false;
        p = p.parent;
      }
      return true;
    });

    // Stage 2: Geometric circular lower-wheel fallback when FBX/GLB wheels aren't named!
    if (topWheels.length < (category === 'bike' ? 2 : 3)) {
      const geoDetected: THREE.Object3D[] = [];
      for (const m of fallbackLeafMeshes) {
        const wb = new THREE.Box3().setFromObject(m);
        if (wb.isEmpty()) continue;
        const wSize = wb.getSize(new THREE.Vector3());
        const wCenter = wb.getCenter(new THREE.Vector3());
        const maxDim = Math.max(wSize.x, wSize.y, wSize.z);
        const yzAspect = wSize.y / Math.max(0.01, wSize.z);
        const lateralOk = category === 'bike' || Math.abs(wCenter.x) >= finalSize.x * 0.16;
        if (
          wCenter.y <= finalSize.y * 0.56 &&
          maxDim >= 0.2 &&
          maxDim <= finalSize.z * 0.36 &&
          yzAspect >= 0.55 &&
          yzAspect <= 1.65 &&
          lateralOk &&
          wSize.x < maxDim * 0.85
        ) {
          geoDetected.push(m);
        }
      }
      if (geoDetected.length >= 2) {
        topWheels = geoDetected;
      }
    }

    const wheels: THREE.Object3D[] = [];
    const frontWheelPivots: THREE.Object3D[] = [];
    let estRadius = category === 'bike' ? 0.34 : category === 'auto' ? 0.26 : category === 'bus' ? 0.52 : 0.36;

    for (const wNode of topWheels) {
      const wb = new THREE.Box3().setFromObject(wNode);
      if (wb.isEmpty()) continue;
      const wSize = wb.getSize(new THREE.Vector3());
      const wCenter = wb.getCenter(new THREE.Vector3());

      const maxDim = Math.max(wSize.x, wSize.y, wSize.z);
      if (maxDim < 0.18 || maxDim > finalSize.z * 0.38) continue;
      if (wCenter.y > finalSize.y * 0.58) continue;
      if (category !== 'bike' && category !== 'auto' && Math.abs(wCenter.x) < finalSize.x * 0.15) continue;

      estRadius = Math.max(estRadius, wSize.y * 0.5);

      // Compute exact axle pivot inside root space (grounded OUTSIDE bodyTilt suspension roll!)
      const pivotLocal = root.worldToLocal(wCenter.clone());
      const steerPivot = new THREE.Group();
      steerPivot.position.copy(pivotLocal);
      steerPivot.name = `WheelSteerPivot_${wNode.name}`;
      root.add(steerPivot);
      steerPivot.updateMatrixWorld(true);

      const wheelSpin = new THREE.Group();
      wheelSpin.position.set(0, 0, 0);
      wheelSpin.name = `WheelSpin_${wNode.name}`;
      steerPivot.add(wheelSpin);
      wheelSpin.updateMatrixWorld(true);

      wheelSpin.attach(wNode);
      wheels.push(wheelSpin);
      mappedParts.push(`wheel:${wNode.name || 'auto'}`);

      const lower = (wNode.name || '').toLowerCase();
      const frontThreshold = category === 'bike' || category === 'auto' ? 0 : finalSize.z * 0.1;
      const isFront =
        lower.includes('front') || /(^|[^a-z])(fl|fr)([^a-z]|$)/.test(lower) || pivotLocal.z > frontThreshold;
      if (isFront) {
        frontWheelPivots.push(steerPivot);
      }
    }

    const mappedKind: VehicleKind = category === 'car' ? 'suv' : category;
    return {
      root,
      bodyTilt,
      isCustomGLB: true,
      info: {
        name: file.name,
        isCustom: true,
        triangles: countTriangles(root),
        animations: ['suspension', 'ackermann_steer', 'body_roll', 'drift_slip', ...(wheels.length ? ['wheels_spin_recentered'] : [])],
        mappedParts: mappedParts.length > 0 ? mappedParts.slice(0, 10) : ['chassis_full'],
        wheelCount: wheels.length,
      },
      kind: mappedKind,
      wheels,
      frontWheelPivots,
      steeringWheel,
      driverDoor,
      headlightMeshes: [],
      brakeLightMeshes: [],
      doorOpenAngle: 0,
      length: Math.max(1.8, Math.min(11, finalSize.z)),
      width: Math.max(0.7, Math.min(3.2, finalSize.x)),
      height: Math.max(1.0, Math.min(4.0, finalSize.y)),
      wheelRadius: THREE.MathUtils.clamp(estRadius, 0.2, 0.72),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

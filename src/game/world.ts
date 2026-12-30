import * as THREE from 'three';
import { SAHARANPUR_LANDMARKS } from './geo';
import { buildSaharanpurRoadGraph, type RoadGraph } from './roadGraph';
import type { ProceduralTexturePack } from './textures';
import type { TimeOfDay } from './types';

export interface ColliderBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  topY: number;
}

export interface ColliderCircle {
  x: number;
  z: number;
  r: number;
}

export interface RampZone {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  axis: 'x' | 'z';
  dir: 1 | -1; // direction going UP
  height: number;
}

export interface DistrictZone {
  name: string;
  x: number;
  z: number;
  r: number;
}

export interface RoadRoute {
  points: THREE.Vector3[];
  laneOffset: number;
}

export interface ShopTrigger {
  name: string;
  x: number;
  z: number;
  r: number;
}

export interface SaharanpurWorld {
  root: THREE.Group;
  boxColliders: ColliderBox[];
  circleColliders: ColliderCircle[];
  ramps: RampZone[];
  districts: DistrictZone[];
  shops: ShopTrigger[];
  fuelStation: { x: number; z: number; r: number };
  trafficRoutes: RoadRoute[];
  sidewalkRoutes: RoadRoute[];
  streetLampBulbs: THREE.MeshStandardMaterial[];
  clockHourHands: THREE.Mesh[];
  clockMinuteHands: THREE.Mesh[];
  fountainParticles: THREE.Points;
  missionPositions: Array<{ id: string; title: string; district: string; reward: number; x: number; z: number }>;
  roadGraph: RoadGraph;
  getDistrictAt: (x: number, z: number) => string;
  getGroundHeight: (x: number, z: number) => number;
  update: (dt: number, elapsed: number, tod: TimeOfDay, focusX?: number, focusZ?: number) => void;
  dispose: () => void;
}

export const WORLD_HALF_SIZE = 285;

export function buildSaharanpurWorld(tex: ProceduralTexturePack): SaharanpurWorld {
  const root = new THREE.Group();
  root.name = 'SaharanpurWorld';

  const boxColliders: ColliderBox[] = [];
  const circleColliders: ColliderCircle[] = [];
  const ramps: RampZone[] = [];
  const streetLampBulbs: THREE.MeshStandardMaterial[] = [];
  const clockHourHands: THREE.Mesh[] = [];
  const clockMinuteHands: THREE.Mesh[] = [];
  const wavingFlags: THREE.Mesh[] = [];
  const roadGraph = buildSaharanpurRoadGraph();
  const trafficSignals: Array<{
    red: THREE.MeshStandardMaterial;
    amber: THREE.MeshStandardMaterial;
    green: THREE.MeshStandardMaterial;
    phaseOffset: number;
  }> = [];

  // Shared PBR materials (with paired Sobel Normal Maps + Roughness Maps)
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: tex.asphalt,
    normalMap: tex.asphaltNormal,
    normalScale: new THREE.Vector2(1.15, 1.15),
    bumpMap: tex.asphaltBump,
    bumpScale: 0.03,
    roughnessMap: tex.asphaltRoughness,
    roughness: 1.0,
    metalness: 0.06,
  });
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: tex.sidewalk,
    normalMap: tex.sidewalkNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.84,
    metalness: 0.02,
  });
  const grassMat = new THREE.MeshStandardMaterial({
    map: tex.grass,
    roughness: 0.94,
    metalness: 0.0,
  });
  const sandstoneMat = new THREE.MeshStandardMaterial({
    map: tex.sandstone,
    normalMap: tex.sandstoneNormal,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: tex.sandstoneRoughness,
    roughness: 1.0,
    metalness: 0.05,
  });
  const creamMat = new THREE.MeshStandardMaterial({
    map: tex.plasterCream,
    roughness: 0.74,
    metalness: 0.03,
  });
  const marbleMat = new THREE.MeshStandardMaterial({
    color: 0xf6f2ea,
    roughness: 0.22,
    metalness: 0.08,
  });
  const brickMat = new THREE.MeshStandardMaterial({
    map: tex.brick,
    normalMap: tex.brickNormal,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 0.85,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    map: tex.woodCarved,
    roughness: 0.72,
    metalness: 0.05,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    roughness: 0.22,
    metalness: 0.88,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x262c34,
    roughness: 0.45,
    metalness: 0.78,
  });
  const curbRedMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.8 });
  const curbWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.8 });
  const laneYellowMat = new THREE.MeshBasicMaterial({
    color: 0xfacc15,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const laneWhiteMat = new THREE.MeshBasicMaterial({
    color: 0xf8fafc,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  // === 0. Procedural GLSL Sky Dome Shader (Atmosphere + Sun Halo + Night Stars) ===
  const skyUniforms = {
    topColor: { value: new THREE.Color(0x285a8c) },
    horizonColor: { value: new THREE.Color(0xe6b584) },
    sunColor: { value: new THREE.Color(0xffe1a8) },
    sunDir: { value: new THREE.Vector3(105, 68, 70).normalize() },
    nightMix: { value: 0.0 },
  };
  const skyGeo = new THREE.SphereGeometry(960, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 sunColor;
      uniform vec3 sunDir;
      uniform float nightMix;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 sky = mix(horizonColor, topColor, pow(h, 0.58));

        // Atmospheric Mie scatter glow & crisp sun/moon disc
        float sunAmt = max(dot(d, normalize(sunDir)), 0.0);
        sky += sunColor * pow(sunAmt, 7.0) * 0.34;
        sky += sunColor * pow(sunAmt, 96.0) * 0.85;
        float disc = smoothstep(0.9986, 0.9994, sunAmt);
        sky = mix(sky, sunColor * 1.45, disc);

        // Subtle procedural stars above horizon at night
        if (nightMix > 0.05 && d.y > 0.08) {
          vec2 cell = floor(d.xz / max(0.15, d.y) * 58.0);
          float star = hash(cell);
          float s = smoothstep(0.994, 0.9995, star) * smoothstep(0.08, 0.35, d.y);
          sky += vec3(0.85, 0.92, 1.0) * s * nightMix * 0.9;
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  root.add(skyDome);

  // === 0b. Multi-Layer Volumetric Drifting Clouds ===
  interface CloudCluster {
    group: THREE.Group;
    baseX: number;
    baseZ: number;
    speed: number;
    baseY: number;
  }
  const cloudClusters: CloudCluster[] = [];
  const cloudGroup = new THREE.Group();
  cloudGroup.name = 'VolumetricClouds';
  const cloudMatPrimary = new THREE.SpriteMaterial({
    map: tex.cloudPuff,
    color: 0xffecd2,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
  });
  const cloudMatShadow = new THREE.SpriteMaterial({
    map: tex.cloudPuff,
    color: 0xc29e88,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  for (let c = 0; c < 18; c++) {
    const cg = new THREE.Group();
    const angle = (c / 18) * Math.PI * 2 + (c % 3) * 0.25;
    const dist = 70 + (c % 5) * 68;
    const bx = Math.cos(angle) * dist;
    const bz = Math.sin(angle) * dist;
    const by = 92 + (c % 4) * 14;
    cg.position.set(bx, by, bz);

    // 4-lobe volumetric puff per cluster (flat underside + bright billowing tops)
    const puffCount = 4 + (c % 2);
    for (let p = 0; p < puffCount; p++) {
      const isUnder = p === 0;
      const sp = new THREE.Sprite(isUnder ? cloudMatShadow : cloudMatPrimary);
      const sx = 46 + ((c * 13 + p * 17) % 34);
      const sy = isUnder ? sx * 0.28 : sx * 0.42;
      sp.scale.set(sx, sy, 1);
      sp.position.set(
        (p - puffCount / 2) * 16 + ((p % 2) * 6 - 3),
        isUnder ? -4.5 : (p % 2) * 5.2,
        ((p * 7 + c * 3) % 14) - 7,
      );
      cg.add(sp);
    }
    cloudGroup.add(cg);
    cloudClusters.push({ group: cg, baseX: bx, baseZ: bz, baseY: by, speed: 1.8 + (c % 4) * 0.85 });
  }
  root.add(cloudGroup);

  // === 1. Continuous Horizon Ground (2200m agricultural outskirts — never floats in void!) ===
  const outerGround = new THREE.Mesh(
    new THREE.PlaneGeometry(2200, 2200),
    new THREE.MeshStandardMaterial({ color: 0x4b633c, roughness: 0.96, metalness: 0 }),
  );
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.06;
  outerGround.receiveShadow = true;
  root.add(outerGround);

  // Inner expanded city base platform (600x600m)
  const cityBase = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), sidewalkMat);
  cityBase.rotation.x = -Math.PI / 2;
  cityBase.position.y = -0.02;
  cityBase.receiveShadow = true;
  root.add(cityBase);

  // === 2. Saharanpur Road Network (4-lane avenues + Ghanta Ghar + Outer Arterial Ring + Malhipur Rd) ===
  const addRoadStrip = (x: number, z: number, w: number, l: number, isEW: boolean) => {
    const repX = isEW ? l / 18 : w / 18;
    const repY = isEW ? w / 18 : l / 18;
    const roadTex = tex.asphalt.clone();
    roadTex.needsUpdate = true;
    roadTex.repeat.set(repX, repY);
    const roadRough = tex.asphaltRoughness.clone();
    roadRough.needsUpdate = true;
    roadRough.repeat.set(repX, repY);
    const roadNorm = tex.asphaltNormal.clone();
    roadNorm.needsUpdate = true;
    roadNorm.repeat.set(repX, repY);
    const mat = asphaltMat.clone();
    mat.map = roadTex;
    mat.roughnessMap = roadRough;
    mat.normalMap = roadNorm;
    const road = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(x, 0.02, z);
    road.receiveShadow = true;
    root.add(road);

    // Center dashed yellow divider + white shoulder lines
    const len = isEW ? w : l;
    const count = Math.floor(len / 8);
    for (let i = -count / 2; i < count / 2; i++) {
      const pos = i * 8 + 4;
      if (Math.hypot(isEW ? x + pos : x, isEW ? z : z + pos) < 26) continue;
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(isEW ? 3.8 : 0.32, isEW ? 0.32 : 3.8), laneYellowMat);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(isEW ? x + pos : x, 0.032, isEW ? z : z + pos);
      root.add(dash);
    }
    const edgeOff = (isEW ? l : w) * 0.44;
    [-edgeOff, edgeOff].forEach((off) => {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(isEW ? w : 0.24, isEW ? 0.24 : l), laneWhiteMat);
      line.rotation.x = -Math.PI / 2;
      line.position.set(isEW ? x : x + off, 0.032, isEW ? z + off : z);
      root.add(line);
    });
  };

  // Cardinal Avenues (Delhi Rd / Malhipur Link South, Ambala Rd North, Court Rd East, Station Rd West)
  addRoadStrip(0, 0, 22, 510, false);
  addRoadStrip(0, 0, 500, 22, true);

  // Inner Ring Boulevard (±120m)
  addRoadStrip(0, 120, 260, 18, true);
  addRoadStrip(0, -120, 260, 18, true);
  addRoadStrip(120, 0, 18, 260, false);
  addRoadStrip(-120, 0, 18, 260, false);

  // Outer Arterial Ring (±218m) linking Hari Mandir, Vinod Vihar, Sharda Nagar, Avas Vikas, Police Line & Malhipur Rd
  addRoadStrip(0, 218, 456, 18, true);
  addRoadStrip(0, -218, 456, 18, true);
  addRoadStrip(218, 0, 18, 456, false);
  addRoadStrip(-218, 0, 18, 456, false);

  // Malhipur Road connector boulevard (East-South highway link)
  addRoadStrip(118, 196, 200, 16, true);

  // Secondary cross roads
  addRoadStrip(0, 62, 240, 12, true);
  addRoadStrip(0, -62, 240, 12, true);
  addRoadStrip(62, 0, 12, 240, false);
  addRoadStrip(-62, 0, 12, 240, false);

  // Ghanta Ghar Roundabout asphalt ring
  const roundabout = new THREE.Mesh(new THREE.RingGeometry(13.5, 29, 64), asphaltMat);
  roundabout.rotation.x = -Math.PI / 2;
  roundabout.position.y = 0.025;
  roundabout.receiveShadow = true;
  root.add(roundabout);

  // Zebra Crossings around Ghanta Ghar & key intersections
  const addZebra = (x: number, z: number, vertical: boolean) => {
    for (let i = -4; i <= 4; i++) {
      const stripe = new THREE.Mesh(
        new THREE.PlaneGeometry(vertical ? 1.1 : 3.8, vertical ? 3.8 : 1.1),
        laneWhiteMat,
      );
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(x + (vertical ? i * 2.0 : 0), 0.034, z + (vertical ? 0 : i * 2.0));
      root.add(stripe);
    }
  };
  addZebra(0, 31, true);
  addZebra(0, -31, true);
  addZebra(31, 0, false);
  addZebra(-31, 0, false);
  addZebra(0, 134, true);
  addZebra(134, 0, false);
  addZebra(-134, 0, false);
  addZebra(0, 204, true);

  // === 2b. Illuminated Ghanta Ghar Golden Sunset Turntable Podium (FF Lobby Stage — smooth low-profile!) ===
  const lobbyPodium = new THREE.Group();
  lobbyPodium.name = 'GhantaGharLobbyPodium';
  lobbyPodium.position.set(0, 0.026, 24);
  const podiumDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(5.2, 5.65, 0.06, 64),
    new THREE.MeshStandardMaterial({ color: 0x1e2430, roughness: 0.28, metalness: 0.65 }),
  );
  podiumDisc.position.y = 0.03;
  podiumDisc.receiveShadow = true;
  lobbyPodium.add(podiumDisc);
  const innerRing = new THREE.Mesh(
    new THREE.RingGeometry(4.65, 4.92, 64),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 1.5, roughness: 0.2 }),
  );
  innerRing.rotation.x = -Math.PI / 2;
  innerRing.position.y = 0.064;
  lobbyPodium.add(innerRing);
  const outerRing = new THREE.Mesh(
    new THREE.RingGeometry(5.25, 5.45, 64),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 1.25, roughness: 0.2 }),
  );
  outerRing.rotation.x = -Math.PI / 2;
  outerRing.position.y = 0.062;
  lobbyPodium.add(outerRing);
  root.add(lobbyPodium);

  // === 2c. GPU-Instanced Road Engineering Details (Manholes, Storm Drains, Speed Breakers, Lane Arrows) ===
  const propDummy = new THREE.Object3D();
  const manholeCoords: Array<[number, number]> = [];
  for (let p = -200; p <= 200; p += 32) {
    if (Math.abs(p) < 34) continue;
    manholeCoords.push([4.2, p], [-4.2, p], [p, 4.2], [p, -4.2]);
  }
  const manholeGeo = new THREE.CylinderGeometry(0.46, 0.48, 0.03, 18);
  const manholeMat = new THREE.MeshStandardMaterial({ color: 0x1e252c, roughness: 0.62, metalness: 0.75 });
  const manholes = new THREE.InstancedMesh(manholeGeo, manholeMat, manholeCoords.length);
  manholeCoords.forEach(([mx, mz], i) => {
    propDummy.position.set(mx, 0.03, mz);
    propDummy.rotation.set(0, 0, 0);
    propDummy.scale.set(1, 1, 1);
    propDummy.updateMatrix();
    manholes.setMatrixAt(i, propDummy.matrix);
  });
  manholes.computeBoundingSphere();
  root.add(manholes);

  const grateCoords: Array<[number, number, number]> = [];
  for (let p = -190; p <= 190; p += 36) {
    if (Math.abs(p) < 36) continue;
    grateCoords.push([9.8, p, 0], [-9.8, p, 0], [p, 9.8, Math.PI / 2], [p, -9.8, Math.PI / 2]);
  }
  const grateGeo = new THREE.BoxGeometry(0.55, 0.025, 1.05);
  const grateMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.52, metalness: 0.85 });
  const grates = new THREE.InstancedMesh(grateGeo, grateMat, grateCoords.length);
  grateCoords.forEach(([gx, gz, ry], i) => {
    propDummy.position.set(gx, 0.032, gz);
    propDummy.rotation.set(0, ry, 0);
    propDummy.scale.set(1, 1, 1);
    propDummy.updateMatrix();
    grates.setMatrixAt(i, propDummy.matrix);
  });
  grates.computeBoundingSphere();
  root.add(grates);

  // Speed Breakers (yellow/black striped bumps on approaches to landmarks)
  const addSpeedBreaker = (x: number, z: number, width: number, isEW: boolean) => {
    const segs = Math.max(4, Math.floor(width / 1.4));
    const segW = width / segs;
    for (let i = 0; i < segs; i++) {
      const off = -width / 2 + segW * (i + 0.5);
      const bump = new THREE.Mesh(
        new THREE.BoxGeometry(isEW ? 1.1 : segW, 0.085, isEW ? segW : 1.1),
        new THREE.MeshStandardMaterial({ color: i % 2 === 0 ? 0xfacc15 : 0x111827, roughness: 0.55 }),
      );
      bump.position.set(isEW ? x : x + off, 0.045, isEW ? z + off : z);
      root.add(bump);
    }
  };
  addSpeedBreaker(0, 146, 18, false);
  addSpeedBreaker(0, 196, 18, false);
  addSpeedBreaker(145, 196, 14, true);
  addSpeedBreaker(-142, 0, 18, true);
  addSpeedBreaker(142, 0, 18, true);
  addSpeedBreaker(0, -148, 18, false);

  // Directional Lane Arrows
  const arrowStemGeo = new THREE.PlaneGeometry(0.42, 2.2);
  arrowStemGeo.rotateX(-Math.PI / 2);
  const arrowHeadGeo = new THREE.ConeGeometry(0.75, 1.4, 3);
  arrowHeadGeo.rotateX(-Math.PI / 2);
  const arrowSpecs: Array<[number, number, number]> = [
    [5.2, 52, 0], [-5.2, 52, Math.PI],
    [5.2, -52, 0], [-5.2, -52, Math.PI],
    [52, 5.2, -Math.PI / 2], [52, -5.2, Math.PI / 2],
    [-52, 5.2, -Math.PI / 2], [-52, -5.2, Math.PI / 2],
    [5.2, 165, 0], [-5.2, 165, Math.PI],
    [95, 192, -Math.PI / 2], [140, 200, Math.PI / 2],
  ];
  arrowSpecs.forEach(([ax, az, rot]) => {
    const ag = new THREE.Group();
    ag.position.set(ax, 0.036, az);
    ag.rotation.y = rot;
    const stem = new THREE.Mesh(arrowStemGeo, laneWhiteMat);
    const head = new THREE.Mesh(arrowHeadGeo, laneWhiteMat);
    head.position.z = 1.6;
    head.scale.set(1, 0.01, 1);
    ag.add(stem, head);
    root.add(ag);
  });

  // Raised greenery median dividers on extended Delhi Rd & Malhipur Rd
  const medianSpecs: Array<[number, number, number, boolean]> = [
    [0, 168, 28, false],
    [0, -168, 28, false],
    [172, 0, 28, true],
    [-172, 0, 28, true],
    [92, 196, 36, true],
  ];
  medianSpecs.forEach(([mx, mz, len, isEW]) => {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(isEW ? len : 1.1, 0.3, isEW ? 1.1 : len), creamMat);
    curb.position.set(mx, 0.15, mz);
    root.add(curb);
    const bush = new THREE.Mesh(new THREE.BoxGeometry(isEW ? len - 1.2 : 0.72, 0.44, isEW ? 0.72 : len - 1.2), grassMat);
    bush.position.set(mx, 0.36, mz);
    root.add(bush);
  });

  // Overhead Highway Sign Gantries
  const addGantry = (x: number, z: number, rotY: number, signIdx: number) => {
    const gg = new THREE.Group();
    gg.position.set(x, 0, z);
    gg.rotation.y = rotY;
    [-10.5, 10.5].forEach((px) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 7.6, 12), ironMat);
      post.position.set(px, 3.8, 0);
      post.castShadow = true;
      gg.add(post);
    });
    const truss = new THREE.Mesh(new THREE.BoxGeometry(21.6, 0.45, 0.45), ironMat);
    truss.position.y = 7.4;
    gg.add(truss);
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(8.8, 2.2, 0.24),
      new THREE.MeshStandardMaterial({ map: tex.signBoards[signIdx % tex.signBoards.length], roughness: 0.35 }),
    );
    board.position.set(0, 7.1, 0.28);
    gg.add(board);
    const boardBack = board.clone();
    boardBack.position.z = -0.28;
    boardBack.rotation.y = Math.PI;
    gg.add(boardBack);
    root.add(gg);
  };
  addGantry(0, 148, 0, 13); // Malhipur Road overhead gantry on Delhi Rd
  addGantry(142, 0, Math.PI / 2, 10); // Avas Vikas gantry
  addGantry(-142, 0, Math.PI / 2, 11); // Sharda Nagar gantry
  addGantry(0, -148, 0, 12); // Vinod Vihar gantry

  // === 3. ICONIC LANDMARK: GHANTA GHAR (SAHARANPUR CLOCK TOWER) at (0, 0) ===
  const ghantaGhar = new THREE.Group();
  ghantaGhar.name = 'GhantaGhar';

  // Roundabout park grass base & alternating red/white curb blocks
  const parkCircle = new THREE.Mesh(new THREE.CylinderGeometry(13.4, 13.6, 0.36, 48), grassMat);
  parkCircle.position.y = 0.18;
  parkCircle.receiveShadow = true;
  ghantaGhar.add(parkCircle);

  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    const curb = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.42, 0.45), i % 2 === 0 ? curbRedMat : curbWhiteMat);
    curb.position.set(Math.cos(a) * 13.45, 0.21, Math.sin(a) * 13.45);
    curb.rotation.y = -a + Math.PI / 2;
    ghantaGhar.add(curb);
  }

  // Ornamental flower ring
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const hedge = new THREE.Mesh(
      new THREE.SphereGeometry(0.92, 12, 10),
      new THREE.MeshStandardMaterial({ color: i % 3 === 0 ? 0xf59e0b : i % 3 === 1 ? 0xec4899 : 0x166534, roughness: 0.85 }),
    );
    hedge.scale.set(1.2, 0.65, 1.2);
    hedge.position.set(Math.cos(a) * 9.5, 0.52, Math.sin(a) * 9.5);
    ghantaGhar.add(hedge);
  }

  // Plinth steps (higher tessellation)
  const plinth1 = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.2, 1.2, 16), sandstoneMat);
  plinth1.position.y = 0.85;
  plinth1.castShadow = true;
  plinth1.receiveShadow = true;
  ghantaGhar.add(plinth1);

  const plinth2 = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.6, 1.4, 16), creamMat);
  plinth2.position.y = 2.1;
  plinth2.castShadow = true;
  ghantaGhar.add(plinth2);

  // Main Tower Shaft (red sandstone with cream corner pilasters)
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(7.2, 15.5, 7.2), sandstoneMat);
  shaft.position.y = 10.4;
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  ghantaGhar.add(shaft);

  // Cream corner pillars (smooth 24-segment)
  [[-3.6, -3.6], [3.6, -3.6], [-3.6, 3.6], [3.6, 3.6]].forEach(([px, pz]) => {
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 16.5, 24), creamMat);
    pillar.position.set(px, 10.6, pz);
    pillar.castShadow = true;
    ghantaGhar.add(pillar);
  });

  // Cornice ledges
  [7.2, 12.6, 18.2, 24.4].forEach((ly, idx) => {
    const sz = idx === 3 ? 8.2 : 8.6;
    const ledge = new THREE.Mesh(new THREE.BoxGeometry(sz, 0.62, sz), creamMat);
    ledge.position.y = ly;
    ledge.castShadow = true;
    ghantaGhar.add(ledge);
  });

  // Decorative arched openings on lower tower
  for (let side = 0; side < 4; side++) {
    const archGroup = new THREE.Group();
    archGroup.rotation.y = (side * Math.PI) / 2;
    const doorRecess = new THREE.Mesh(new THREE.BoxGeometry(2.8, 4.6, 0.4), new THREE.MeshStandardMaterial({ color: 0x24140d, roughness: 0.9 }));
    doorRecess.position.set(0, 5.2, 3.52);
    archGroup.add(doorRecess);
    const archRing = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.25, 12, 20, Math.PI), creamMat);
    archRing.position.set(0, 7.1, 3.62);
    archGroup.add(archRing);
    ghantaGhar.add(archGroup);
  }

  // Clock Chamber
  const clockChamber = new THREE.Mesh(new THREE.BoxGeometry(6.4, 6.2, 6.4), creamMat);
  clockChamber.position.y = 21.3;
  clockChamber.castShadow = true;
  ghantaGhar.add(clockChamber);

  // 4 Illuminated Clock Faces with animated hands!
  const clockFaceMat = new THREE.MeshStandardMaterial({
    map: tex.clockFace,
    emissive: 0xffe4b5,
    emissiveMap: tex.clockFace,
    emissiveIntensity: 0.35,
    roughness: 0.35,
  });
  const handMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.4 });
  const rimProto = new THREE.TorusGeometry(2.2, 0.22, 20, 48);
  const dialProto = new THREE.CircleGeometry(2.15, 48);
  for (let side = 0; side < 4; side++) {
    const cg = new THREE.Group();
    cg.rotation.y = (side * Math.PI) / 2;
    const rim = new THREE.Mesh(rimProto, goldMat);
    rim.position.set(0, 21.4, 3.25);
    cg.add(rim);
    const dial = new THREE.Mesh(dialProto, clockFaceMat);
    dial.position.set(0, 21.4, 3.26);
    cg.add(dial);
    const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.15, 0.08), handMat);
    hourHand.geometry.translate(0, 0.45, 0);
    hourHand.position.set(0, 21.4, 3.32);
    cg.add(hourHand);
    clockHourHands.push(hourHand);

    const minHand = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.68, 0.09), handMat);
    minHand.geometry.translate(0, 0.72, 0);
    minHand.position.set(0, 21.4, 3.35);
    cg.add(minHand);
    clockMinuteHands.push(minHand);

    ghantaGhar.add(cg);
  }

  // Ornate Chhatri Dome (Ultra High-Poly LatheGeometry!)
  const chhatriBase = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.9, 1.2, 24), sandstoneMat);
  chhatriBase.position.y = 25.2;
  ghantaGhar.add(chhatriBase);

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 3.6, 16), creamMat);
    col.position.set(Math.cos(a) * 2.75, 27.6, Math.sin(a) * 2.75);
    ghantaGhar.add(col);
  }

  const domeProfile = [
    new THREE.Vector2(0.02, 4.8),
    new THREE.Vector2(0.32, 4.1),
    new THREE.Vector2(1.4, 3.2),
    new THREE.Vector2(2.85, 2.0),
    new THREE.Vector2(3.35, 1.0),
    new THREE.Vector2(2.95, 0.1),
    new THREE.Vector2(2.85, 0),
  ];
  const onionDome = new THREE.Mesh(new THREE.LatheGeometry(domeProfile, 48), sandstoneMat);
  onionDome.position.y = 29.3;
  onionDome.castShadow = true;
  ghantaGhar.add(onionDome);

  const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.22, 3.2, 16), goldMat);
  finial.position.y = 35.2;
  ghantaGhar.add(finial);
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.34, 18, 16), goldMat);
  orb.position.y = 34.4;
  ghantaGhar.add(orb);

  // Welcome signboard facing Delhi Road
  const ghantaSign = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.7, 0.22), new THREE.MeshStandardMaterial({ map: tex.signBoards[0], roughness: 0.4 }));
  ghantaSign.position.set(0, 3.6, 12.2);
  ghantaGhar.add(ghantaSign);

  root.add(ghantaGhar);
  circleColliders.push({ x: 0, z: 0, r: 7.4 });

  // === 4. SAHARANPUR JUNCTION RAILWAY STATION (West Sector) ===
  const station = new THREE.Group();
  station.position.set(-92, 0, -28);
  const stMain = new THREE.Mesh(new THREE.BoxGeometry(16, 10, 42), brickMat);
  stMain.position.y = 5;
  stMain.castShadow = true;
  stMain.receiveShadow = true;
  station.add(stMain);
  // Twin station domes
  [-14, 14].forEach((zOff) => {
    const tower = new THREE.Mesh(new THREE.BoxGeometry(7, 15, 7), sandstoneMat);
    tower.position.set(2, 7.5, zOff);
    tower.castShadow = true;
    station.add(tower);
    const sd = new THREE.Mesh(new THREE.LatheGeometry(domeProfile, 24), creamMat);
    sd.scale.setScalar(0.82);
    sd.position.set(2, 15, zOff);
    station.add(sd);
  });
  // Arched canopy facing east road
  const stCanopy = new THREE.Mesh(new THREE.BoxGeometry(8, 0.5, 36), new THREE.MeshStandardMaterial({ color: 0x0c4a6e, roughness: 0.4, metalness: 0.6 }));
  stCanopy.position.set(11, 5.2, 0);
  stCanopy.castShadow = true;
  station.add(stCanopy);
  const stBoard = new THREE.Mesh(new THREE.BoxGeometry(0.3, 2.2, 11), new THREE.MeshStandardMaterial({ map: tex.signBoards[2], roughness: 0.35 }));
  stBoard.position.set(15.1, 6.2, 0);
  station.add(stBoard);
  // Parked Indian Express Train behind station
  const railMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4, metalness: 0.85 });
  [-1.1, 1.1].forEach((rx) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 86), railMat);
    rail.position.set(-14 + rx, 0.1, 0);
    station.add(rail);
  });
  const loco = new THREE.Mesh(new THREE.BoxGeometry(3.1, 3.8, 12), new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.5 }));
  loco.position.set(-14, 2.2, 18);
  loco.castShadow = true;
  station.add(loco);
  for (let c = 0; c < 3; c++) {
    const coach = new THREE.Mesh(
      new THREE.BoxGeometry(3.0, 3.5, 13),
      new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.4, metalness: 0.4 }),
    );
    coach.position.set(-14, 2.05, 4 - c * 14.5);
    coach.castShadow = true;
    station.add(coach);
  }
  root.add(station);
  boxColliders.push({ minX: -102, maxX: -83, minZ: -50, maxZ: -6, topY: 11 });

  // === 5. JAMA MASJID (North-West Heritage Sector) ===
  const masjid = new THREE.Group();
  masjid.position.set(-90, 0, -90);
  const mBase = new THREE.Mesh(new THREE.BoxGeometry(28, 8.5, 24), marbleMat);
  mBase.position.y = 4.25;
  mBase.castShadow = true;
  mBase.receiveShadow = true;
  masjid.add(mBase);
  const mDome = new THREE.Mesh(new THREE.LatheGeometry(domeProfile, 32), marbleMat);
  mDome.scale.set(2.2, 2.0, 2.2);
  mDome.position.set(0, 8.4, 0);
  mDome.castShadow = true;
  masjid.add(mDome);
  [-11, 11].forEach((mx) => {
    const min = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.5, 26, 20), sandstoneMat);
    min.position.set(mx, 13, 9);
    min.castShadow = true;
    masjid.add(min);
    const md = new THREE.Mesh(new THREE.LatheGeometry(domeProfile, 16), marbleMat);
    md.scale.setScalar(0.45);
    md.position.set(mx, 26, 9);
    masjid.add(md);
  });
  root.add(masjid);
  boxColliders.push({ minX: -105, maxX: -75, minZ: -103, maxZ: -77, topY: 12 });

  // === 6. COMPANY BAGH / GANDHI PARK (East Sector) ===
  const bagh = new THREE.Group();
  bagh.position.set(90, 0, -30);
  const baghGrass = new THREE.Mesh(new THREE.PlaneGeometry(46, 48), grassMat);
  baghGrass.rotation.x = -Math.PI / 2;
  baghGrass.position.y = 0.06;
  baghGrass.receiveShadow = true;
  bagh.add(baghGrass);

  // Decorative park entrance gate
  const gateL = new THREE.Mesh(new THREE.BoxGeometry(2.2, 6.2, 2.2), sandstoneMat);
  gateL.position.set(-22, 3.1, -6);
  bagh.add(gateL);
  const gateR = gateL.clone();
  gateR.position.z = 6;
  bagh.add(gateR);
  const gateTop = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.8, 15.5), sandstoneMat);
  gateTop.position.set(-22, 6.8, 0);
  bagh.add(gateTop);
  const baghSign = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.8, 9), new THREE.MeshStandardMaterial({ map: tex.signBoards[3], roughness: 0.4 }));
  baghSign.position.set(-23.4, 6.8, 0);
  bagh.add(baghSign);

  // Tiered Lotus Fountain
  const fPool = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 6.0, 0.85, 32), marbleMat);
  fPool.position.y = 0.45;
  bagh.add(fPool);
  const fWater = new THREE.Mesh(
    new THREE.CircleGeometry(5.1, 32),
    new THREE.MeshPhysicalMaterial({ color: 0x0ea5e9, roughness: 0.08, metalness: 0.1, clearcoat: 1.0 }),
  );
  fWater.rotation.x = -Math.PI / 2;
  fWater.position.y = 0.89;
  bagh.add(fWater);
  const fTier = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 0.7, 2.2, 24), marbleMat);
  fTier.position.y = 1.6;
  bagh.add(fTier);
  root.add(bagh);
  circleColliders.push({ x: 90, z: -30, r: 5.9 });

  // Fountain animated spray particles
  const fCount = 120;
  const fPos = new Float32Array(fCount * 3);
  const fSeed = new Float32Array(fCount);
  for (let i = 0; i < fCount; i++) {
    fSeed[i] = Math.random();
    fPos[i * 3] = 90;
    fPos[i * 3 + 1] = 2.6;
    fPos[i * 3 + 2] = -30;
  }
  const fGeo = new THREE.BufferGeometry();
  fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
  const fountainParticles = new THREE.Points(
    fGeo,
    new THREE.PointsMaterial({ color: 0xe0f2fe, size: 0.32, transparent: true, opacity: 0.85 }),
  );
  root.add(fountainParticles);

  // === 7. BHARAT FUEL PETROL PUMP (South Sector on Delhi Road) ===
  const pump = new THREE.Group();
  pump.position.set(36, 0, 88);
  const pCanopy = new THREE.Mesh(
    new THREE.BoxGeometry(16, 1.1, 20),
    new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.35, metalness: 0.3 }),
  );
  pCanopy.position.y = 5.6;
  pCanopy.castShadow = true;
  pump.add(pCanopy);
  const pFascia = new THREE.Mesh(new THREE.BoxGeometry(16.4, 0.5, 20.4), new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35 }));
  pFascia.position.y = 6.2;
  pump.add(pFascia);
  const pSign = new THREE.Mesh(new THREE.BoxGeometry(8.5, 1.8, 0.28), new THREE.MeshStandardMaterial({ map: tex.signBoards[6], roughness: 0.3 }));
  pSign.position.set(0, 6.2, 10.35);
  pump.add(pSign);
  [[-5.5, -6], [5.5, -6], [-5.5, 6], [5.5, 6]].forEach(([px, pz]) => {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 5.4, 16), creamMat);
    col.position.set(px, 2.7, pz);
    col.castShadow = true;
    pump.add(col);
  });
  [-4, 4].forEach((pz) => {
    const dispenser = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.9, 0.9), new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35 }));
    dispenser.position.set(0, 0.95, pz);
    pump.add(dispenser);
  });
  root.add(pump);

  // === 8. STUNT JUMP RAMP on Delhi Road ===
  const rampGroup = new THREE.Group();
  const rampShape = new THREE.Shape();
  rampShape.moveTo(0, 0);
  rampShape.lineTo(14, 0);
  rampShape.lineTo(14, 3.8);
  rampShape.closePath();
  const rampGeo = new THREE.ExtrudeGeometry(rampShape, { depth: 6.4, bevelEnabled: false });
  rampGeo.translate(-7, 0, -3.2);
  rampGeo.rotateY(-Math.PI / 2); // Slopes UP towards +Z (south)
  const rampMesh = new THREE.Mesh(rampGeo, new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72 }));
  rampMesh.position.set(-5.5, 0.02, 86);
  rampMesh.castShadow = true;
  rampMesh.receiveShadow = true;
  rampGroup.add(rampMesh);
  const rampStripe = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.08, 1.2), new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 }));
  rampStripe.position.set(-5.5, 3.65, 92.2);
  rampStripe.rotation.x = -0.26;
  rampGroup.add(rampStripe);
  root.add(rampGroup);
  ramps.push({ minX: -8.8, maxX: -2.2, minZ: 79, maxZ: 93, axis: 'z', dir: 1, height: 3.8 });

  // === 9. Dense Saharanpur City Blocks (Lakdi Bazaar, Bada Bazar, Court Rd, Residential) ===
  const facadeMats = [
    new THREE.MeshStandardMaterial({ map: tex.facadeWarm, roughness: 0.78 }),
    new THREE.MeshStandardMaterial({ map: tex.facadeBlue, roughness: 0.78 }),
    new THREE.MeshStandardMaterial({ map: tex.facadeOchre, roughness: 0.78 }),
    new THREE.MeshStandardMaterial({ map: tex.facadeTerracotta, roughness: 0.78 }),
  ];
  const awningColors = [0xb91c1c, 0x0369a1, 0x15803d, 0xd97706, 0x7e22ce];
  const tankMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45 });
  const shutterMat = new THREE.MeshStandardMaterial({ color: 0x3f4752, roughness: 0.52, metalness: 0.65 });
  const acBoxMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.48, metalness: 0.28 });
  const acFanMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.65, metalness: 0.45 });
  const dishMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.36, metalness: 0.32, side: THREE.DoubleSide });
  const dishGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.02, 0),
      new THREE.Vector2(0.28, 0.05),
      new THREE.Vector2(0.54, 0.17),
      new THREE.Vector2(0.68, 0.32),
    ],
    18,
  );

  const addBuilding = (
    x: number,
    z: number,
    w: number,
    h: number,
    d: number,
    matIdx: number,
    signIdx?: number,
    isWoodShop = false,
  ) => {
    const bg = new THREE.Group();
    bg.position.set(x, 0, z);
    const seed = Math.abs(Math.round(x * 7 + z * 13));

    const bMesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), isWoodShop ? woodMat : facadeMats[matIdx % facadeMats.length]);
    bMesh.position.y = h / 2;
    bMesh.castShadow = true;
    bMesh.receiveShadow = true;
    bg.add(bMesh);

    // Molded rooftop cornice band + parapet wall
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(w + 0.72, 0.34, d + 0.72), sandstoneMat);
    cornice.position.y = h + 0.04;
    cornice.castShadow = true;
    bg.add(cornice);

    const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.45, 0.75, d + 0.45), creamMat);
    parapet.position.y = h + 0.48;
    bg.add(parapet);

    // 4 decorative corner parapet posts
    const postGeo = new THREE.BoxGeometry(0.68, 1.15, 0.68);
    [
      [-w / 2 - 0.05, -d / 2 - 0.05],
      [w / 2 + 0.05, -d / 2 - 0.05],
      [-w / 2 - 0.05, d / 2 + 0.05],
      [w / 2 + 0.05, d / 2 + 0.05],
    ].forEach(([px, pz]) => {
      const post = new THREE.Mesh(postGeo, sandstoneMat);
      post.position.set(px, h + 0.68, pz);
      bg.add(post);
    });

    // Protruding molded stone window ledge / floor belt course on mid levels
    const floors = Math.floor(h / 3.8);
    for (let f = 1; f < floors; f++) {
      const belt = new THREE.Mesh(new THREE.BoxGeometry(w + 0.38, 0.24, d + 0.38), creamMat);
      belt.position.y = f * 3.8 + 0.1;
      bg.add(belt);
    }

    // Ground-floor recessed storefront rolling shutter bays
    const bayCount = Math.max(2, Math.floor(w / 5.4));
    const baySpan = (w * 0.84) / bayCount;
    for (let b = 0; b < bayCount; b++) {
      const bx = -w * 0.42 + baySpan * (b + 0.5);
      const shutter = new THREE.Mesh(new THREE.BoxGeometry(baySpan * 0.8, 2.75, 0.14), shutterMat);
      shutter.position.set(bx, 1.38, d / 2 + 0.06);
      bg.add(shutter);
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(baySpan * 0.88, 0.22, 0.26), creamMat);
      lintel.position.set(bx, 2.86, d / 2 + 0.1);
      bg.add(lintel);
    }

    // Cantilevered balcony slab + iron railing on taller buildings
    if (h >= 11) {
      const balW = Math.min(w * 0.66, 9.5);
      const balY = 7.45;
      const slab = new THREE.Mesh(new THREE.BoxGeometry(balW, 0.22, 1.45), creamMat);
      slab.position.set(0, balY, d / 2 + 0.72);
      slab.castShadow = true;
      bg.add(slab);
      const railTop = new THREE.Mesh(new THREE.BoxGeometry(balW, 0.08, 0.08), ironMat);
      railTop.position.set(0, balY + 1.02, d / 2 + 1.36);
      bg.add(railTop);
      const railPosts = Math.max(4, Math.floor(balW / 1.1));
      for (let r = 0; r <= railPosts; r++) {
        const rx = -balW / 2 + (balW * r) / railPosts;
        const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 1.02, 6), ironMat);
        bar.position.set(rx, balY + 0.51, d / 2 + 1.36);
        bg.add(bar);
      }
      // Side railings
      [-balW / 2, balW / 2].forEach((sx) => {
        const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 1.38), ironMat);
        sideRail.position.set(sx, balY + 1.02, d / 2 + 0.7);
        bg.add(sideRail);
      });
    }

    // Outdoor AC condenser unit + fan grille on upper side wall (alternating sides)
    const acSide = seed % 2 === 0 ? 1 : -1;
    const acGroup = new THREE.Group();
    acGroup.position.set(acSide * (w / 2 + 0.28), Math.min(h - 2.6, 8.2), d * 0.22);
    const acBody = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.68, 0.92), acBoxMat);
    acBody.castShadow = true;
    acGroup.add(acBody);
    const acFan = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.06, 14), acFanMat);
    acFan.rotation.z = Math.PI / 2;
    acFan.position.set(acSide * 0.22, 0, -0.1);
    acGroup.add(acFan);
    bg.add(acGroup);

    // Rooftop water tank (classic UP skyline silhouette!)
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 1.35, 16), tankMat);
    tank.position.set(w * 0.25, h + 1.25, -d * 0.2);
    bg.add(tank);

    // Rooftop satellite dish on alternating buildings
    if (seed % 2 === 0) {
      const satGroup = new THREE.Group();
      satGroup.position.set(-w * 0.24, h + 0.85, d * 0.14);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.1, 8), ironMat);
      mast.position.y = 0.55;
      satGroup.add(mast);
      const dish = new THREE.Mesh(dishGeo, dishMat);
      dish.position.set(0, 1.15, 0);
      dish.rotation.x = 0.95;
      dish.rotation.y = (seed % 5) * 0.4 - 0.8;
      satGroup.add(dish);
      bg.add(satGroup);
    }

    // Ground awning
    const awningMat = new THREE.MeshStandardMaterial({
      color: awningColors[Math.abs(Math.round(x + z)) % awningColors.length],
      roughness: 0.8,
    });
    const awning = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.14, 1.8), awningMat);
    awning.position.set(0, 3.6, d / 2 + 0.85);
    awning.rotation.x = 0.22;
    awning.castShadow = true;
    bg.add(awning);

    // Optional authentic Saharanpur signboard
    if (signIdx !== undefined) {
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(Math.min(w * 0.8, 7.2), 1.4, 0.18),
        new THREE.MeshStandardMaterial({ map: tex.signBoards[signIdx % tex.signBoards.length], roughness: 0.38 }),
      );
      sign.position.set(0, 4.7, d / 2 + 0.18);
      bg.add(sign);
    }

    root.add(bg);
    boxColliders.push({
      minX: x - w / 2,
      maxX: x + w / 2,
      minZ: z - d / 2,
      maxZ: z + d / 2,
      topY: h + 0.7,
    });
  };

  // NE Block: Lakdi Bazaar (Wood Craft Market)
  addBuilding(34, -36, 16, 11, 16, 0, 1, true);
  addBuilding(34, -84, 18, 12, 16, 2, 1, true);
  addBuilding(88, -84, 18, 14, 18, 1, 5, false);
  addBuilding(46, -15, 10, 9.5, 10, 3, 4, false); // Chai Junction near Ghanta Ghar

  // NW Block: Bada Bazar Heritage Quarter
  addBuilding(-35, -36, 18, 12.5, 16, 3, 7);
  addBuilding(-38, -84, 16, 11, 15, 0, 7);
  addBuilding(-88, 36, 18, 14, 16, 1, 2);

  // SW Block: Market & Residential
  addBuilding(-36, 36, 18, 13, 16, 2, 4);
  addBuilding(-36, 86, 18, 11.5, 18, 3, 5);
  addBuilding(-88, 86, 20, 13, 18, 0, 7);

  // SE Block: Court Road & Commercial
  addBuilding(36, 36, 18, 13.5, 16, 1, 5);
  addBuilding(88, 36, 22, 16, 18, 2, 5);
  addBuilding(88, 88, 20, 14.5, 18, 0, 4);

  // Outer Perimeter Skyline Buildings (frames city naturally)
  const outerPositions: Array<[number, number, number, number, number]> = [
    [-148, -90, 20, 14, 18], [-148, -36, 22, 16, 18], [-148, 36, 20, 13, 18], [-148, 90, 22, 15, 18],
    [148, -90, 22, 15, 18], [148, -36, 20, 14, 18], [148, 36, 22, 17, 18], [148, 90, 20, 13, 18],
    [-90, -148, 20, 14, 18], [-36, -148, 22, 16, 18], [36, -148, 20, 13, 18], [90, -148, 22, 15, 18],
    [-90, 148, 22, 15, 18], [-36, 148, 20, 14, 18], [36, 148, 22, 16, 18], [90, 148, 20, 13, 18],
  ];
  outerPositions.forEach(([ox, oz, ow, oh, od], idx) => {
    addBuilding(ox, oz, ow, oh, od, idx % 4);
  });

  // === 9b. SIX NEW REAL SAHARANPUR LANDMARKS ===

  // (A) SHRI HARI MANDIR (North-East Sector: 165, 0, -145)
  const mandir = new THREE.Group();
  mandir.name = 'ShriHariMandir';
  mandir.position.set(165, 0, -145);
  const saffronMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.55 });
  const terracottaMat = new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.72 });

  const mCourtyard = new THREE.Mesh(new THREE.BoxGeometry(42, 0.35, 38), marbleMat);
  mCourtyard.position.y = 0.18;
  mCourtyard.receiveShadow = true;
  mandir.add(mCourtyard);
  const mPlinth = new THREE.Mesh(new THREE.BoxGeometry(28, 2.2, 22), sandstoneMat);
  mPlinth.position.y = 1.4;
  mPlinth.castShadow = true;
  mPlinth.receiveShadow = true;
  mandir.add(mPlinth);
  for (let st = 0; st < 5; st++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(10, 0.42, 1.4), marbleMat);
    step.position.set(0, 0.42 * (st + 1), 11.4 + (4 - st) * 0.9);
    mandir.add(step);
  }
  const sanctum = new THREE.Mesh(new THREE.BoxGeometry(22, 6.2, 16), creamMat);
  sanctum.position.y = 5.4;
  sanctum.castShadow = true;
  mandir.add(sanctum);
  const shikharaProfile = [
    new THREE.Vector2(0.05, 11.8),
    new THREE.Vector2(0.65, 10.6),
    new THREE.Vector2(1.45, 9.0),
    new THREE.Vector2(2.35, 6.5),
    new THREE.Vector2(3.15, 3.6),
    new THREE.Vector2(3.6, 1.2),
    new THREE.Vector2(3.9, 0),
  ];
  // 3 ornate carved shikhara spires (tall central + flanking)
  [[0, 0, 1.15], [-6.8, -0.5, 0.72], [6.8, -0.5, 0.72]].forEach(([sx, sz, sc]) => {
    const spire = new THREE.Mesh(new THREE.LatheGeometry(shikharaProfile, 24), saffronMat);
    spire.scale.set(sc, sc, sc);
    spire.position.set(sx, 8.4, sz);
    spire.castShadow = true;
    mandir.add(spire);
    const kalash = new THREE.Mesh(new THREE.SphereGeometry(0.45 * sc, 16, 14), goldMat);
    kalash.position.set(sx, 8.4 + 12.1 * sc, sz);
    mandir.add(kalash);
  });
  const mFlagPole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 4.5, 10), goldMat);
  mFlagPole.position.set(0, 23.4, 0);
  mandir.add(mFlagPole);
  const mFlag = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.4, 6, 2), new THREE.MeshStandardMaterial({ color: 0xf97316, side: THREE.DoubleSide, roughness: 0.6 }));
  mFlag.position.set(1.3, 24.8, 0);
  wavingFlags.push(mFlag);
  mandir.add(mFlag);
  // Entrance mandap pillars
  [-8, -4, 4, 8].forEach((px) => {
    const pil = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.42, 6.2, 16), marbleMat);
    pil.position.set(px, 5.4, 9.2);
    pil.castShadow = true;
    mandir.add(pil);
  });
  const mSign = new THREE.Mesh(new THREE.BoxGeometry(8.2, 2.0, 0.24), new THREE.MeshStandardMaterial({ map: tex.signBoards[8], roughness: 0.35 }));
  mSign.position.set(0, 7.6, 18.2);
  mandir.add(mSign);
  [-4.6, 4.6].forEach((px) => {
    const gp = new THREE.Mesh(new THREE.BoxGeometry(1.4, 7.2, 1.4), sandstoneMat);
    gp.position.set(px, 3.6, 18.2);
    gp.castShadow = true;
    mandir.add(gp);
  });
  root.add(mandir);
  boxColliders.push({ minX: 151, maxX: 179, minZ: -156, maxZ: -134, topY: 12 });

  // (B) POLICE LINE UP-11 (South-West Sector: -165, 0, 145)
  const policeLine = new THREE.Group();
  policeLine.name = 'SaharanpurPoliceLine';
  policeLine.position.set(-165, 0, 145);
  const paradeGround = new THREE.Mesh(new THREE.PlaneGeometry(54, 48), new THREE.MeshStandardMaterial({ color: 0x8b7e6b, roughness: 0.92 }));
  paradeGround.rotation.x = -Math.PI / 2;
  paradeGround.position.y = 0.05;
  paradeGround.receiveShadow = true;
  policeLine.add(paradeGround);
  const hqBuilding = new THREE.Mesh(new THREE.BoxGeometry(36, 9.5, 14), creamMat);
  hqBuilding.position.set(0, 4.75, -16);
  hqBuilding.castShadow = true;
  hqBuilding.receiveShadow = true;
  policeLine.add(hqBuilding);
  const hqBand = new THREE.Mesh(new THREE.BoxGeometry(36.4, 1.1, 14.4), new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.38 }));
  hqBand.position.set(0, 6.2, -16);
  policeLine.add(hqBand);
  const hqRedBand = new THREE.Mesh(new THREE.BoxGeometry(36.5, 0.55, 14.5), new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.38 }));
  hqRedBand.position.set(0, 7.05, -16);
  policeLine.add(hqRedBand);
  // Watchtower
  const wtLegs = new THREE.Mesh(new THREE.BoxGeometry(4.2, 10, 4.2), ironMat);
  wtLegs.position.set(22, 5, -12);
  wtLegs.castShadow = true;
  policeLine.add(wtLegs);
  const wtCab = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.2, 5.6), creamMat);
  wtCab.position.set(22, 11.4, -12);
  policeLine.add(wtCab);
  // Tall Tricolor flagpole on parade ground
  const triPole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 16, 14), chromeMatForWorld());
  function chromeMatForWorld() {
    return new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.2, metalness: 0.9 });
  }
  triPole.position.set(0, 8, 2);
  policeLine.add(triPole);
  const flagTop = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.85, 6, 1), new THREE.MeshStandardMaterial({ color: 0xf97316, side: THREE.DoubleSide }));
  flagTop.position.set(1.9, 15.2, 2);
  const flagMid = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.85, 6, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
  flagMid.position.set(1.9, 14.35, 2);
  const flagBot = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.85, 6, 1), new THREE.MeshStandardMaterial({ color: 0x15803d, side: THREE.DoubleSide }));
  flagBot.position.set(1.9, 13.5, 2);
  wavingFlags.push(flagTop, flagMid, flagBot);
  policeLine.add(flagTop, flagMid, flagBot);
  // Grand arched entry gate & red-white barrier
  [-7.5, 7.5].forEach((px) => {
    const gp = new THREE.Mesh(new THREE.BoxGeometry(2.2, 8.2, 2.2), brickMat);
    gp.position.set(px, 4.1, 22);
    gp.castShadow = true;
    policeLine.add(gp);
  });
  const pGateTop = new THREE.Mesh(new THREE.BoxGeometry(17.4, 2.2, 2.5), creamMat);
  pGateTop.position.set(0, 8.2, 22);
  policeLine.add(pGateTop);
  const pBoard = new THREE.Mesh(new THREE.BoxGeometry(9.2, 2.0, 0.25), new THREE.MeshStandardMaterial({ map: tex.signBoards[9], roughness: 0.35 }));
  pBoard.position.set(0, 8.2, 23.4);
  policeLine.add(pBoard);
  root.add(policeLine);
  boxColliders.push({ minX: -183, maxX: -147, minZ: 122, maxZ: 136, topY: 11 });

  // (C) AVAS VIKAS COLONY (East Sector: 175, 0, 15)
  const avas = new THREE.Group();
  avas.name = 'AvasVikasColony';
  avas.position.set(175, 0, 15);
  const avasArch = new THREE.Mesh(new THREE.BoxGeometry(2.4, 7.4, 14), creamMat);
  avasArch.position.set(-22, 6.2, 0);
  avas.add(avasArch);
  [-6.5, 6.5].forEach((pz) => {
    const col = new THREE.Mesh(new THREE.BoxGeometry(2.2, 6.2, 2.2), sandstoneMat);
    col.position.set(-22, 3.1, pz);
    avas.add(col);
  });
  const avasSign = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.1, 9.6), new THREE.MeshStandardMaterial({ map: tex.signBoards[10], roughness: 0.35 }));
  avasSign.position.set(-23.4, 6.6, 0);
  avas.add(avasSign);
  const pocketPark = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), grassMat);
  pocketPark.rotation.x = -Math.PI / 2;
  pocketPark.position.set(2, 0.06, 0);
  avas.add(pocketPark);
  // Planned residential blocks with balconies & roof pergolas
  [[4, -22, 16, 13, 12], [22, -4, 14, 15, 16], [4, 24, 18, 12, 12]].forEach(([bx, bz, bw, bh, bd], idx) => {
    addBuilding(175 + bx, 15 + bz, bw, bh, bd, (idx + 1) % 4);
    const balc = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.72, 0.25, 1.8), creamMat);
    balc.position.set(bx, 6.5, bz + bd / 2 + 0.85);
    avas.add(balc);
  });
  root.add(avas);

  // (D) SHARDA NAGAR (West Market-Residential Sector: -175, 0, -10)
  const sharda = new THREE.Group();
  sharda.name = 'ShardaNagar';
  sharda.position.set(-175, 0, -10);
  [-6.5, 6.5].forEach((pz) => {
    const col = new THREE.Mesh(new THREE.BoxGeometry(2.0, 6.8, 2.0), terracottaMat);
    col.position.set(22, 3.4, pz);
    sharda.add(col);
  });
  const sTop = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.0, 15.2), creamMat);
  sTop.position.set(22, 7.2, 0);
  sharda.add(sTop);
  const sSign = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.0, 9.6), new THREE.MeshStandardMaterial({ map: tex.signBoards[11], roughness: 0.35 }));
  sSign.position.set(23.4, 7.2, 0);
  sharda.add(sSign);
  [[-6, -24, 16, 11, 14, 4], [-6, 22, 18, 12, 14, 7], [-24, -2, 14, 14, 18, 5]].forEach(([bx, bz, bw, bh, bd, sg], idx) => {
    addBuilding(-175 + bx, -10 + bz, bw, bh, bd, idx % 4, sg);
  });
  root.add(sharda);

  // (E) VINOD VIHAR (North-West Leafy Colony: -155, 0, -175)
  const vinod = new THREE.Group();
  vinod.name = 'VinodVihar';
  vinod.position.set(-155, 0, -175);
  const vvPark = new THREE.Mesh(new THREE.PlaneGeometry(36, 36), grassMat);
  vvPark.rotation.x = -Math.PI / 2;
  vvPark.position.y = 0.06;
  vinod.add(vvPark);
  const vvSign = new THREE.Mesh(new THREE.BoxGeometry(9.2, 2.0, 0.28), new THREE.MeshStandardMaterial({ map: tex.signBoards[12], roughness: 0.35 }));
  vvSign.position.set(0, 6.8, 19);
  vinod.add(vvSign);
  [-5.8, 5.8].forEach((px) => {
    const col = new THREE.Mesh(new THREE.BoxGeometry(1.8, 6.8, 1.8), sandstoneMat);
    col.position.set(px, 3.4, 19);
    vinod.add(col);
  });
  // Gated villas with terracotta pitched roofs
  [[-18, -14], [18, -14], [-18, 4], [18, 4]].forEach(([vx, vz], idx) => {
    addBuilding(-155 + vx, -175 + vz, 11, 6.8, 10, idx % 4);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(8.5, 3.2, 4), terracottaMat);
    roof.position.set(vx, 8.6, vz);
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    vinod.add(roof);
  });
  root.add(vinod);

  // (F) MALHIPUR ROAD CORRIDOR (South-East Highway Link: x = 110..175, z = 196)
  const malhipur = new THREE.Group();
  malhipur.name = 'MalhipurRoad';
  // Bus Shelter Stop for UP Roadways Express!
  const shelterRoof = new THREE.Mesh(new THREE.BoxGeometry(10.5, 0.35, 3.6), new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.35, metalness: 0.5 }));
  shelterRoof.position.set(112, 3.2, 184);
  shelterRoof.castShadow = true;
  malhipur.add(shelterRoof);
  [-4.4, 4.4].forEach((px) => {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 3.2, 12), ironMat);
    post.position.set(112 + px, 1.6, 183);
    malhipur.add(post);
  });
  const shelterBoard = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.15, 0.18), new THREE.MeshStandardMaterial({ map: tex.signBoards[14], roughness: 0.35 }));
  shelterBoard.position.set(112, 3.8, 185.6);
  malhipur.add(shelterBoard);
  // Roadside dhabas & workshops along Malhipur Rd
  addBuilding(65, 174, 14, 8.5, 12, 2, 4);
  addBuilding(155, 174, 16, 9.5, 12, 3, 5);
  addBuilding(85, 240, 18, 11, 14, 0, 13);
  addBuilding(160, 240, 20, 12, 14, 1, 6);
  root.add(malhipur);

  // === 10. Multi-Branch Bark-Textured Organic Trees (GPU Instanced!) ===
  const treeCoords: Array<[number, number, number]> = [];
  // Company Bagh dense lush grove
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const rad = 11 + (i % 3) * 5.2;
    treeCoords.push([90 + Math.cos(a) * rad, -30 + Math.sin(a) * rad, 0.92 + (i % 4) * 0.14]);
  }
  // Hari Mandir courtyard shade trees
  [[146, -132], [184, -132], [146, -160], [184, -160]].forEach(([tx, tz]) => treeCoords.push([tx, tz, 1.05]));
  // Vinod Vihar leafy avenue trees
  [[-172, -190], [-140, -190], [-172, -160], [-140, -160], [-155, -175]].forEach(([tx, tz]) => treeCoords.push([tx, tz, 1.08]));
  // Avas Vikas pocket park trees
  [[168, 8], [185, 8], [168, 22], [185, 22]].forEach(([tx, tz]) => treeCoords.push([tx, tz, 0.95]));
  // Avenue shade trees along extended roads
  [-180, -150, -100, -76, -44, 44, 76, 100, 150, 180].forEach((p) => {
    treeCoords.push([13.2, p, 0.88], [-13.2, p, 0.88], [p, 13.2, 0.88], [p, -13.2, 0.88]);
  });
  // Outer horizon treeline ring
  for (let i = 0; i < 84; i++) {
    const a = (i / 84) * Math.PI * 2;
    const r = 248 + (i % 5) * 14;
    treeCoords.push([Math.cos(a) * r, Math.sin(a) * r, 1.38 + (i % 3) * 0.35]);
  }

  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.42, 3.85, 12);
  trunkGeo.translate(0, 1.92, 0);
  const trunkMat = new THREE.MeshStandardMaterial({
    map: tex.bark,
    normalMap: tex.barkNormal,
    normalScale: new THREE.Vector2(1.3, 1.3),
    roughness: 0.92,
  });
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCoords.length);
  trunks.castShadow = true;

  // 3 diverging bark branches per tree (instanced!)
  const branchGeo = new THREE.CylinderGeometry(0.08, 0.16, 2.2, 8);
  branchGeo.translate(0, 1.1, 0);
  const branches = new THREE.InstancedMesh(branchGeo, trunkMat, treeCoords.length * 3);
  branches.castShadow = true;

  // 4 layered organic foliage sub-crowns per tree
  const crownGeo = new THREE.IcosahedronGeometry(2.35, 2);
  crownGeo.translate(0, 4.9, 0);
  const crownMat = new THREE.MeshStandardMaterial({ color: 0x2f6d31, roughness: 0.82 });
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, treeCoords.length);
  crowns.castShadow = true;

  const crownUpperGeo = new THREE.IcosahedronGeometry(1.62, 1);
  crownUpperGeo.translate(0.65, 6.25, -0.45);
  const crownsUpper = new THREE.InstancedMesh(crownUpperGeo, crownMat, treeCoords.length);
  crownsUpper.castShadow = true;

  const crownSideAGeo = new THREE.IcosahedronGeometry(1.48, 1);
  crownSideAGeo.translate(-1.35, 4.65, 0.72);
  const crownsSideA = new THREE.InstancedMesh(crownSideAGeo, crownMat, treeCoords.length);
  crownsSideA.castShadow = true;

  const crownSideBGeo = new THREE.IcosahedronGeometry(1.4, 1);
  crownSideBGeo.translate(1.22, 4.45, 0.95);
  const crownsSideB = new THREE.InstancedMesh(crownSideBGeo, crownMat, treeCoords.length);

  const dummy = new THREE.Object3D();
  const bDummy = new THREE.Object3D();
  const tint = new THREE.Color();
  treeCoords.forEach(([tx, tz, sc], idx) => {
    const rotY = idx * 1.1;
    dummy.position.set(tx, 0, tz);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix();
    trunks.setMatrixAt(idx, dummy.matrix);
    crowns.setMatrixAt(idx, dummy.matrix);
    crownsUpper.setMatrixAt(idx, dummy.matrix);
    crownsSideA.setMatrixAt(idx, dummy.matrix);
    crownsSideB.setMatrixAt(idx, dummy.matrix);

    // 3 diverging branches anchored near top of trunk
    for (let b = 0; b < 3; b++) {
      const ang = rotY + (b * Math.PI * 2) / 3;
      bDummy.position.set(tx, 2.85 * sc, tz);
      bDummy.rotation.set(0.55, ang, 0);
      bDummy.scale.set(sc, sc, sc);
      bDummy.updateMatrix();
      branches.setMatrixAt(idx * 3 + b, bDummy.matrix);
    }

    tint.setHSL(0.28 + ((idx % 5) - 2) * 0.018, 0.44, 0.27 + (idx % 3) * 0.05);
    crowns.setColorAt(idx, tint);
    tint.offsetHSL(0.015, 0.04, 0.06);
    crownsUpper.setColorAt(idx, tint);
    tint.offsetHSL(-0.02, -0.02, -0.03);
    crownsSideA.setColorAt(idx, tint);
    crownsSideB.setColorAt(idx, tint);
  });
  trunks.computeBoundingSphere();
  branches.computeBoundingSphere();
  crowns.computeBoundingSphere();
  crownsUpper.computeBoundingSphere();
  crownsSideA.computeBoundingSphere();
  crownsSideB.computeBoundingSphere();
  root.add(trunks, branches, crowns, crownsUpper, crownsSideA, crownsSideB);

  // === 10b. GPU InstancedMesh Street Props (Roadside Bollards + Lakdi Bazaar Carved Crates) ===
  const bollardCoords: Array<[number, number]> = [];
  for (let i = -8; i <= 8; i++) {
    const p = i * 16;
    if (Math.abs(p) < 32) continue;
    bollardCoords.push([11.4, p], [-11.4, p], [p, 11.4], [p, -11.4]);
  }
  const bollardGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.92, 12);
  bollardGeo.translate(0, 0.46, 0);
  const bollardMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.72 });
  const bollards = new THREE.InstancedMesh(bollardGeo, bollardMat, bollardCoords.length);
  bollards.castShadow = true;

  const bandGeo = new THREE.CylinderGeometry(0.118, 0.118, 0.14, 12);
  bandGeo.translate(0, 0.72, 0);
  const bandMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xd97706, emissiveIntensity: 0.22, roughness: 0.3 });
  const bollardBands = new THREE.InstancedMesh(bandGeo, bandMat, bollardCoords.length);

  bollardCoords.forEach(([bx, bz], idx) => {
    dummy.position.set(bx, 0, bz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bollards.setMatrixAt(idx, dummy.matrix);
    bollardBands.setMatrixAt(idx, dummy.matrix);
  });
  bollards.computeBoundingSphere();
  bollardBands.computeBoundingSphere();
  root.add(bollards, bollardBands);

  // Carved timber crates near Lakdi Bazaar & Bada Bazar
  const crateSpecs: Array<[number, number, number, number]> = [
    [25, -28, 0.95, 0.2], [26.2, -28.6, 0.85, -0.35], [25.6, -28.3, 0.75, 0.5],
    [25, -75, 1.0, 0.1], [26.5, -74.5, 0.9, 0.8], [-25, -28, 0.95, -0.2],
    [-26.3, -29, 0.8, 0.4], [38, -26, 0.88, 0.15],
  ];
  const crateGeo = new THREE.BoxGeometry(1.1, 1.0, 1.1);
  const crates = new THREE.InstancedMesh(crateGeo, woodMat, crateSpecs.length);
  crates.castShadow = true;
  crates.receiveShadow = true;
  crateSpecs.forEach(([cx, cz, sc, ry], idx) => {
    const stackY = idx === 2 ? 1.0 : 0;
    dummy.position.set(cx, (sc * 0.5) + stackY, cz);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.set(sc, sc, sc);
    dummy.updateMatrix();
    crates.setMatrixAt(idx, dummy.matrix);
  });
  crates.computeBoundingSphere();
  root.add(crates);

  // === 11. Street Lamps along Main Avenues ===
  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff3c4,
    emissive: 0xffd166,
    emissiveIntensity: 0.4,
    roughness: 0.2,
  });
  streetLampBulbs.push(lampBulbMat);
  const lampPositions: Array<[number, number, number]> = [];
  [-96, -48, 48, 96].forEach((p) => {
    lampPositions.push([12.2, p, 0], [-12.2, p, Math.PI], [p, 12.2, Math.PI / 2], [p, -12.2, -Math.PI / 2]);
  });
  lampPositions.forEach(([lx, lz, rot]) => {
    const lg = new THREE.Group();
    lg.position.set(lx, 0, lz);
    lg.rotation.y = rot;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 7.2, 10), ironMat);
    pole.position.y = 3.6;
    lg.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.1, 0.12), ironMat);
    arm.position.set(-0.7, 7.1, 0);
    lg.add(arm);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), lampBulbMat);
    bulb.position.set(-1.35, 6.95, 0);
    lg.add(bulb);
    root.add(lg);
  });

  // === 11b. Electric Utility Poles + Drooping Overhead Catenary Power Lines ===
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7, metalness: 0.3 });
  const insulatorMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.25, metalness: 0.4 });
  const addPowerRun = (points: Array<[number, number]>, crossbarAlongX: boolean) => {
    const anchorsA: THREE.Vector3[] = [];
    const anchorsB: THREE.Vector3[] = [];
    points.forEach(([px, pz]) => {
      const pg = new THREE.Group();
      pg.position.set(px, 0, pz);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.17, 9.2, 8), ironMat);
      pole.position.y = 4.6;
      pole.castShadow = true;
      pg.add(pole);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(crossbarAlongX ? 2.4 : 0.14, 0.14, crossbarAlongX ? 0.14 : 2.4), ironMat);
      arm.position.y = 8.45;
      pg.add(arm);
      const offset = 0.92;
      const dx = crossbarAlongX ? offset : 0;
      const dz = crossbarAlongX ? 0 : offset;
      [
        [dx, dz],
        [-dx, -dz],
      ].forEach(([ix, iz]) => {
        const ins = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.24, 8), insulatorMat);
        ins.position.set(ix, 8.62, iz);
        pg.add(ins);
      });
      anchorsA.push(new THREE.Vector3(px + dx, 8.68, pz + dz));
      anchorsB.push(new THREE.Vector3(px - dx, 8.68, pz - dz));
      root.add(pg);
    });
    for (let i = 0; i < points.length - 1; i++) {
      [
        [anchorsA[i], anchorsA[i + 1]],
        [anchorsB[i], anchorsB[i + 1]],
      ].forEach(([p0, p1]) => {
        const mid = p0.clone().lerp(p1, 0.5);
        mid.y -= 0.78;
        const curve = new THREE.QuadraticBezierCurve3(p0, mid, p1);
        const cable = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.028, 5, false), cableMat);
        root.add(cable);
      });
    }
  };
  // Lakdi Bazaar & Delhi Road overhead stretches
  addPowerRun([[19.5, -18], [19.5, -48], [19.5, -78], [19.5, -108]], true);
  addPowerRun([[-19.5, -18], [-19.5, -48], [-19.5, -78], [-19.5, -108]], true);
  addPowerRun([[19.5, 22], [19.5, 56], [19.5, 92], [19.5, 128]], true);
  addPowerRun([[26, 13.5], [58, 13.5], [90, 13.5], [122, 13.5]], false);

  // === 11c. Cycling Intersection Traffic Signal Gantries ===
  const sigSpecs: Array<[number, number, number, number]> = [
    [13.4, 29.5, 0, 0],
    [-13.4, -29.5, Math.PI, 0],
    [29.5, -13.4, -Math.PI / 2, Math.PI],
    [-29.5, 13.4, Math.PI / 2, Math.PI],
  ];
  sigSpecs.forEach(([sx, sz, rotY, phaseOffset]) => {
    const sg = new THREE.Group();
    sg.position.set(sx, 0, sz);
    sg.rotation.y = rotY;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 6.4, 10), ironMat);
    pole.position.y = 3.2;
    pole.castShadow = true;
    sg.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.16, 0.16), ironMat);
    arm.position.set(-1.85, 6.2, 0);
    sg.add(arm);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.46, 1.38, 0.34), new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.4, metalness: 0.6 }));
    housing.position.set(-2.95, 5.75, 0);
    sg.add(housing);
    const redMat = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 0.1, roughness: 0.25 });
    const ambMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0.1, roughness: 0.25 });
    const grnMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 0.1, roughness: 0.25 });
    const lensGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.06, 14);
    [
      [redMat, 6.18],
      [ambMat, 5.75],
      [grnMat, 5.32],
    ].forEach(([lMat, ly]) => {
      const lens = new THREE.Mesh(lensGeo, lMat as THREE.MeshStandardMaterial);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(-2.95, ly as number, 0.17);
      sg.add(lens);
    });
    trafficSignals.push({ red: redMat, amber: ambMat, green: grnMat, phaseOffset });
    root.add(sg);
  });

  // === 11d. Cast-Iron & Timber Park Benches (Company Bagh, Ghanta Ghar, Vinod Vihar) ===
  const benchPositions: Array<[number, number, number]> = [
    [78, -22, 0], [102, -22, 0], [78, -38, Math.PI], [102, -38, Math.PI],
    [13.5, 13.5, -Math.PI * 0.75], [-13.5, 13.5, Math.PI * 0.75], [-13.5, -13.5, Math.PI * 0.25], [13.5, -13.5, -Math.PI * 0.25],
    [-148, -168, 0.2], [-162, -168, -0.2],
  ];
  benchPositions.forEach(([bx, bz, rotY]) => {
    const bg = new THREE.Group();
    bg.position.set(bx, 0, bz);
    bg.rotation.y = rotY;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.09, 0.56), woodMat);
    seat.position.y = 0.48;
    seat.castShadow = true;
    bg.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.48, 0.08), woodMat);
    back.position.set(0, 0.84, -0.24);
    back.rotation.x = -0.18;
    bg.add(back);
    [-0.86, 0.86].forEach((lx) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.48, 0.52), ironMat);
      leg.position.set(lx, 0.24, 0);
      bg.add(leg);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.26, 0.52), ironMat);
      arm.position.set(lx, 0.62, -0.02);
      bg.add(arm);
    });
    root.add(bg);
  });

  // === 12. Districts, Shops, AI Traffic & Pedestrian Routes, 12 Chained Missions ===
  const districts: DistrictZone[] = [
    { name: 'Ghanta Ghar Chowk', x: 0, z: 0, r: 44 },
    { name: 'Saharanpur Junction', x: -92, z: -28, r: 45 },
    { name: 'Jama Masjid Quarter', x: -90, z: -90, r: 42 },
    { name: 'Company Bagh (Gandhi Park)', x: 90, z: -30, r: 46 },
    { name: 'Lakdi Bazaar (Wood Craft)', x: 38, z: -58, r: 44 },
    { name: 'Bada Bazar', x: -36, z: -38, r: 42 },
    { name: 'Bharat Fuel · Delhi Road', x: 36, z: 88, r: 42 },
    { name: 'Court Road', x: 64, z: 48, r: 46 },
    { name: 'Shri Hari Mandir', x: 165, z: -145, r: 48 },
    { name: 'Police Line · UP-11', x: -165, z: 145, r: 52 },
    { name: 'Avas Vikas Colony', x: 175, z: 15, r: 52 },
    { name: 'Sharda Nagar', x: -175, z: -10, r: 52 },
    { name: 'Vinod Vihar', x: -155, z: -175, r: 52 },
    { name: 'Malhipur Road', x: 118, z: 196, r: 68 },
  ];

  const shops: ShopTrigger[] = [
    { name: 'UP-11 Auto Garage', x: 88, z: -66, r: 14 },
    { name: 'Sharma Chai & Gear', x: 46, z: -6, r: 14 },
    { name: 'Bada Bazar Armory', x: -24, z: 36, r: 14 },
    { name: 'Bharat Fuel Station', x: 36, z: 88, r: 16 },
    { name: 'Malhipur Road Highway Hub', x: 112, z: 186, r: 16 },
  ];

  // Traffic Loop Routes around Outer Arterial Ring, Inner Ring & Malhipur Link
  const trafficRoutes: RoadRoute[] = [
    {
      laneOffset: 4.5,
      points: [
        new THREE.Vector3(120, 0, 120),
        new THREE.Vector3(120, 0, -120),
        new THREE.Vector3(-120, 0, -120),
        new THREE.Vector3(-120, 0, 120),
      ],
    },
    {
      laneOffset: -4.5,
      points: [
        new THREE.Vector3(-62, 0, 62),
        new THREE.Vector3(62, 0, 62),
        new THREE.Vector3(62, 0, -62),
        new THREE.Vector3(-62, 0, -62),
      ],
    },
    {
      laneOffset: 4.8,
      points: [
        new THREE.Vector3(218, 0, 218),
        new THREE.Vector3(218, 0, -218),
        new THREE.Vector3(-218, 0, -218),
        new THREE.Vector3(-218, 0, 218),
      ],
    },
  ];

  const sidewalkRoutes: RoadRoute[] = [
    {
      laneOffset: 0,
      points: [
        new THREE.Vector3(24, 0, 24),
        new THREE.Vector3(54, 0, 24),
        new THREE.Vector3(54, 0, -24),
        new THREE.Vector3(24, 0, -24),
      ],
    },
    {
      laneOffset: 0,
      points: [
        new THREE.Vector3(-24, 0, -24),
        new THREE.Vector3(-54, 0, -24),
        new THREE.Vector3(-54, 0, 24),
        new THREE.Vector3(-24, 0, 24),
      ],
    },
    {
      laneOffset: 0,
      points: [
        new THREE.Vector3(74, 0, -18),
        new THREE.Vector3(106, 0, -18),
        new THREE.Vector3(106, 0, -42),
        new THREE.Vector3(74, 0, -42),
      ],
    },
    {
      laneOffset: 0,
      points: [
        new THREE.Vector3(150, 0, 10),
        new THREE.Vector3(195, 0, 10),
        new THREE.Vector3(195, 0, 24),
        new THREE.Vector3(150, 0, 24),
      ],
    },
    {
      laneOffset: 0,
      points: [
        new THREE.Vector3(-156, 0, -12),
        new THREE.Vector3(-192, 0, -12),
        new THREE.Vector3(-192, 0, 10),
        new THREE.Vector3(-156, 0, 10),
      ],
    },
  ];

  const missionPositions = [
    { id: 'm1', title: 'Reach Saharanpur Junction', district: 'Saharanpur Junction', reward: 2500, x: -72, z: -24 },
    { id: 'm2', title: 'Wood Craft Cargo Pickup', district: 'Lakdi Bazaar', reward: 3500, x: 34, z: -22 },
    { id: 'm3', title: 'Visit Shri Hari Mandir', district: 'Shri Hari Mandir', reward: 4500, x: 165, z: -124 },
    { id: 'm4', title: 'Meet Contact at Company Bagh', district: 'Company Bagh', reward: 4000, x: 74, z: -28 },
    { id: 'm5', title: 'Avas Vikas Express Delivery', district: 'Avas Vikas Colony', reward: 4200, x: 156, z: 15 },
    { id: 'm6', title: 'Sharda Nagar Bazar Run', district: 'Sharda Nagar', reward: 3800, x: -154, z: -10 },
    { id: 'm7', title: 'Vinod Vihar Checkpoint', district: 'Vinod Vihar', reward: 4800, x: -155, z: -152 },
    { id: 'm8', title: 'Police Line HQ Inspection', district: 'Police Line · UP-11', reward: 5200, x: -165, z: 168 },
    { id: 'm9', title: 'Malhipur Road Bus Stop', district: 'Malhipur Road', reward: 5500, x: 112, z: 196 },
    { id: 'm10', title: 'Refuel at Bharat Fuel', district: 'Delhi Road', reward: 3000, x: 36, z: 88 },
    { id: 'm11', title: 'Jama Masjid Heritage Stop', district: 'Jama Masjid Quarter', reward: 4600, x: -90, z: -72 },
    { id: 'm12', title: 'Grand Return to Ghanta Ghar', district: 'Ghanta Ghar Chowk', reward: 7500, x: 0, z: 24 },
  ];

  const getDistrictAt = (x: number, z: number): string => {
    let best = 'Saharanpur City';
    let bestDist = Infinity;
    for (const d of districts) {
      const dist = Math.hypot(x - d.x, z - d.z);
      if (dist < d.r && dist < bestDist) {
        best = d.name;
        bestDist = dist;
      }
    }
    return best;
  };

  const getGroundHeight = (x: number, z: number): number => {
    for (const r of ramps) {
      if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) {
        const t =
          r.axis === 'z'
            ? r.dir === 1
              ? (z - r.minZ) / (r.maxZ - r.minZ)
              : (r.maxZ - z) / (r.maxZ - r.minZ)
            : r.dir === 1
            ? (x - r.minX) / (r.maxX - r.minX)
            : (r.maxX - x) / (r.maxX - r.minX);
        return Math.max(0, Math.min(1, t)) * r.height;
      }
    }
    return 0;
  };

  // === 13. Verified Road-Graph Connectors & 3D Rain Particle System ===
  const graphRoadGroup = new THREE.Group();
  graphRoadGroup.name = 'SaharanpurRoadGraphOverlays';
  const lanePaintMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });
  for (const edge of roadGraph.edges) {
    const a = roadGraph.nodes[edge.from];
    const b = roadGraph.nodes[edge.to];
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 2) continue;
    const midX = (a.x + b.x) / 2;
    const midZ = (a.z + b.z) / 2;
    const yaw = Math.atan2(dx, dz);
    // Subtle road deck overlay connecting verified GPS nodes smoothly
    const deck = new THREE.Mesh(new THREE.PlaneGeometry(edge.width * 0.72, len), asphaltMat);
    deck.rotation.x = -Math.PI / 2;
    deck.rotation.z = -yaw;
    deck.position.set(midX, 0.015, midZ);
    deck.receiveShadow = true;
    graphRoadGroup.add(deck);

    // Center dashed lane guide on major corridors
    if (edge.roadType === 'highway' || edge.roadType === 'arterial') {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(0.22, len * 0.85), lanePaintMat);
      dash.rotation.x = -Math.PI / 2;
      dash.rotation.z = -yaw;
      dash.position.set(midX, 0.025, midZ);
      graphRoadGroup.add(dash);
    }
  }
  root.add(graphRoadGroup);

  // Subtle roadside marker signposts for verified GPS landmarks (Ambala Rd, Bus Stand, Railway Rd, etc.)
  const signPostGeo = new THREE.CylinderGeometry(0.08, 0.1, 3.6, 8);
  const signPanelGeo = new THREE.BoxGeometry(2.6, 0.65, 0.12);
  const signBoardMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.45, metalness: 0.15 });
  SAHARANPUR_LANDMARKS.slice(0, 12).forEach((lm) => {
    const marker = new THREE.Group();
    marker.position.set(lm.x + 8, 0, lm.z + 8);
    const pole = new THREE.Mesh(signPostGeo, ironMat);
    pole.position.y = 1.8;
    marker.add(pole);
    const panel = new THREE.Mesh(signPanelGeo, signBoardMat);
    panel.position.y = 3.4;
    marker.add(panel);
    root.add(marker);
  });

  // Dynamic 3D Rain Streaks (1,200 streaks recycled around camera focus point)
  const rainCount = 1200;
  const rainPositions = new Float32Array(rainCount * 6);
  const rainSpeeds = new Float32Array(rainCount);
  const rainOffsetsX = new Float32Array(rainCount);
  const rainOffsetsZ = new Float32Array(rainCount);
  const rainOffsetsY = new Float32Array(rainCount);
  for (let i = 0; i < rainCount; i++) {
    rainOffsetsX[i] = (Math.random() - 0.5) * 90;
    rainOffsetsZ[i] = (Math.random() - 0.5) * 90;
    rainOffsetsY[i] = Math.random() * 38;
    rainSpeeds[i] = 28 + Math.random() * 14;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: 0xcbe5ff,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  rainLines.visible = false;
  root.add(rainLines);

  const update = (dt: number, elapsed: number, tod: TimeOfDay, focusX = 0, focusZ = 0) => {
    const isNight = tod === 'night';
    const isRain = tod === 'rain' || tod === 'heavy_rain' || tod === 'monsoon';
    const rainStrength = tod === 'monsoon' ? 1.0 : tod === 'heavy_rain' ? 0.78 : tod === 'rain' ? 0.45 : 0;

    // Update sky dome & volumetric clouds across all 10 time/weather presets
    if (tod === 'morning') {
      skyUniforms.topColor.value.setHex(0x4a90d9);
      skyUniforms.horizonColor.value.setHex(0xfde6c4);
      skyUniforms.sunColor.value.setHex(0xfff1cf);
      skyUniforms.sunDir.value.set(-95, 58, 75).normalize();
      skyUniforms.nightMix.value = 0.0;
      cloudMatPrimary.color.setHex(0xfff7ed);
      cloudMatPrimary.opacity = 0.52;
      cloudMatShadow.color.setHex(0x94a3b8);
      cloudMatShadow.opacity = 0.28;
    } else if (tod === 'afternoon' || tod === 'day') {
      skyUniforms.topColor.value.setHex(0x2d78c2);
      skyUniforms.horizonColor.value.setHex(0xbde0f6);
      skyUniforms.sunColor.value.setHex(0xfff5db);
      skyUniforms.sunDir.value.set(70, 140, 55).normalize();
      skyUniforms.nightMix.value = 0.0;
      cloudMatPrimary.color.setHex(0xffffff);
      cloudMatPrimary.opacity = 0.64;
      cloudMatShadow.color.setHex(0x94a3b8);
      cloudMatShadow.opacity = 0.34;
    } else if (tod === 'sunset') {
      skyUniforms.topColor.value.setHex(0x1f365c);
      skyUniforms.horizonColor.value.setHex(0xea7a48);
      skyUniforms.sunColor.value.setHex(0xffb36b);
      skyUniforms.sunDir.value.set(125, 24, 55).normalize();
      skyUniforms.nightMix.value = 0.2;
      cloudMatPrimary.color.setHex(0xfdba74);
      cloudMatPrimary.opacity = 0.68;
      cloudMatShadow.color.setHex(0x7c2d12);
      cloudMatShadow.opacity = 0.48;
    } else if (tod === 'cloudy') {
      skyUniforms.topColor.value.setHex(0x526578);
      skyUniforms.horizonColor.value.setHex(0xa8b5c2);
      skyUniforms.sunColor.value.setHex(0xdbe4ee);
      skyUniforms.sunDir.value.set(45, 110, 40).normalize();
      skyUniforms.nightMix.value = 0.08;
      cloudMatPrimary.color.setHex(0xdbe4ee);
      cloudMatPrimary.opacity = 0.85;
      cloudMatShadow.color.setHex(0x64748b);
      cloudMatShadow.opacity = 0.56;
    } else if (tod === 'fog') {
      skyUniforms.topColor.value.setHex(0x94a3b8);
      skyUniforms.horizonColor.value.setHex(0xdbe2ea);
      skyUniforms.sunColor.value.setHex(0xe2e8f0);
      skyUniforms.sunDir.value.set(40, 80, 30).normalize();
      skyUniforms.nightMix.value = 0.05;
      cloudMatPrimary.color.setHex(0xe2e8f0);
      cloudMatPrimary.opacity = 0.72;
      cloudMatShadow.color.setHex(0x94a3b8);
      cloudMatShadow.opacity = 0.44;
    } else if (isRain) {
      skyUniforms.topColor.value.setHex(tod === 'monsoon' ? 0x16202e : 0x2c3b4c);
      skyUniforms.horizonColor.value.setHex(tod === 'monsoon' ? 0x3b4d61 : 0x64748b);
      skyUniforms.sunColor.value.setHex(0x94a3b8);
      skyUniforms.sunDir.value.set(-20, 90, -25).normalize();
      skyUniforms.nightMix.value = tod === 'monsoon' ? 0.55 : 0.25;
      cloudMatPrimary.color.setHex(tod === 'monsoon' ? 0x334155 : 0x64748b);
      cloudMatPrimary.opacity = 0.92;
      cloudMatShadow.color.setHex(0x0f172a);
      cloudMatShadow.opacity = 0.72;
    } else if (tod === 'night') {
      skyUniforms.topColor.value.setHex(0x050b18);
      skyUniforms.horizonColor.value.setHex(0x16243d);
      skyUniforms.sunColor.value.setHex(0xcbd5e1);
      skyUniforms.sunDir.value.set(-55, 95, -45).normalize();
      skyUniforms.nightMix.value = 1.0;
      cloudMatPrimary.color.setHex(0x334155);
      cloudMatPrimary.opacity = 0.36;
      cloudMatShadow.color.setHex(0x0f172a);
      cloudMatShadow.opacity = 0.45;
    } else {
      // Golden Hour Saharanpur
      skyUniforms.topColor.value.setHex(0x285a8c);
      skyUniforms.horizonColor.value.setHex(0xe8b482);
      skyUniforms.sunColor.value.setHex(0xffd79e);
      skyUniforms.sunDir.value.set(105, 68, 70).normalize();
      skyUniforms.nightMix.value = 0.0;
      cloudMatPrimary.color.setHex(0xffedd5);
      cloudMatPrimary.opacity = 0.62;
      cloudMatShadow.color.setHex(0xb88b72);
      cloudMatShadow.opacity = 0.42;
    }

    // Wet road specular reflection shift during rain/monsoon
    const targetRoadRough = isRain ? 0.24 - rainStrength * 0.09 : 1.0;
    const targetRoadMetal = isRain ? 0.22 + rainStrength * 0.14 : 0.06;
    asphaltMat.roughness += (targetRoadRough - asphaltMat.roughness) * Math.min(1, dt * 1.5);
    asphaltMat.metalness += (targetRoadMetal - asphaltMat.metalness) * Math.min(1, dt * 1.5);

    // Rain particle update around active player/camera coordinates
    rainLines.visible = isRain;
    if (isRain) {
      rainMat.opacity = 0.35 + rainStrength * 0.42;
      const windX = rainStrength * 0.65;
      const arr = rainGeo.attributes.position.array as Float32Array;
      const streakLen = 0.85 + rainStrength * 1.15;
      for (let i = 0; i < rainCount; i++) {
        rainOffsetsY[i] -= rainSpeeds[i] * (0.75 + rainStrength * 0.45) * dt;
        rainOffsetsX[i] += windX * 4 * dt;
        if (rainOffsetsY[i] < 0) {
          rainOffsetsY[i] = 34 + Math.random() * 8;
          rainOffsetsX[i] = (Math.random() - 0.5) * 90;
          rainOffsetsZ[i] = (Math.random() - 0.5) * 90;
        }
        const bx = focusX + rainOffsetsX[i];
        const by = rainOffsetsY[i];
        const bz = focusZ + rainOffsetsZ[i];
        const idx = i * 6;
        arr[idx] = bx;
        arr[idx + 1] = by;
        arr[idx + 2] = bz;
        arr[idx + 3] = bx - windX * 0.55;
        arr[idx + 4] = by + streakLen;
        arr[idx + 5] = bz;
      }
      rainGeo.attributes.position.needsUpdate = true;
    }

    // Drift volumetric cloud clusters smoothly across Saharanpur sky
    const cloudSpeedMult = isRain ? 2.1 : 1.0;
    for (let i = 0; i < cloudClusters.length; i++) {
      const c = cloudClusters[i];
      const wrapped = ((c.baseX + elapsed * c.speed * cloudSpeedMult + 420) % 840) - 420;
      c.group.position.x = wrapped;
      c.group.position.y = c.baseY + Math.sin(elapsed * 0.14 + i) * 1.4;
    }

    // Animate Ghanta Ghar Clock Hands
    const minAngle = -(elapsed * 0.08);
    const hrAngle = minAngle / 12 - 0.85;
    for (const h of clockHourHands) h.rotation.z = hrAngle;
    for (const m of clockMinuteHands) m.rotation.z = minAngle;

    // Gentle breeze animation on Shri Hari Mandir & Police Line tricolor flags
    for (let i = 0; i < wavingFlags.length; i++) {
      const f = wavingFlags[i];
      f.rotation.y = Math.sin(elapsed * (isRain ? 5.2 : 2.8) + i * 0.45) * (isRain ? 0.24 : 0.14);
    }

    // Street lamp brightness (ON during night, sunset, fog, rain/monsoon)
    const lampsOn = isNight || tod === 'sunset' || tod === 'fog' || isRain;
    for (const bm of streetLampBulbs) {
      bm.emissiveIntensity = isNight ? 2.8 : lampsOn ? 1.9 : 0.32;
    }

    // Cycle intersection traffic lights (Red 0-5s, Amber 5-6.5s, Green 6.5-11.5s)
    for (let i = 0; i < trafficSignals.length; i++) {
      const s = trafficSignals[i];
      const cyc = (elapsed + s.phaseOffset * 2.1) % 12;
      const isRed = cyc < 5.5;
      const isAmber = cyc >= 5.5 && cyc < 7.0;
      const isGreen = cyc >= 7.0;
      s.red.emissiveIntensity = isRed ? 2.8 : 0.08;
      s.amber.emissiveIntensity = isAmber ? 2.6 : 0.08;
      s.green.emissiveIntensity = isGreen ? 2.8 : 0.08;
    }

    // Company Bagh animated lotus fountain spray
    const posArr = fGeo.attributes.position.array as Float32Array;
    for (let i = 0; i < fCount; i++) {
      const phase = (elapsed * 0.9 + fSeed[i]) % 1;
      const angle = i * 2.39996;
      const radius = phase * 3.8;
      posArr[i * 3] = 90 + Math.cos(angle) * radius;
      posArr[i * 3 + 1] = 2.6 + Math.sin(phase * Math.PI) * 3.2;
      posArr[i * 3 + 2] = -30 + Math.sin(angle) * radius;
    }
    fGeo.attributes.position.needsUpdate = true;
  };

  const dispose = () => {
    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry && !disposedGeos.has(mesh.geometry)) {
        mesh.geometry.dispose();
        disposedGeos.add(mesh.geometry);
      }
      if (mesh.material) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (!disposedMats.has(m)) {
            m.dispose();
            disposedMats.add(m);
          }
        }
      }
    });
    rainGeo.dispose();
    rainMat.dispose();
    skyGeo.dispose();
    skyMat.dispose();
    cloudMatPrimary.dispose();
    cloudMatShadow.dispose();
  };

  return {
    root,
    boxColliders,
    circleColliders,
    ramps,
    districts,
    shops,
    fuelStation: { x: 36, z: 88, r: 11 },
    trafficRoutes,
    sidewalkRoutes,
    streetLampBulbs,
    clockHourHands,
    clockMinuteHands,
    fountainParticles,
    missionPositions,
    roadGraph,
    getDistrictAt,
    getGroundHeight,
    update,
    dispose,
  };
}

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ProceduralAudio } from './audio';
import {
  buildHeroCharacter,
  buildNPCMesh,
  buildVehicleMesh,
  clearCustomAnimationClip,
  loadCustomAnimationClipGLB,
  loadCustomCharacterGLB,
  loadCustomVehicleGLB,
  setCharacterFacingOffset,
  updateCharacterAnimation,
  type CharacterRig,
  type VehicleRig,
} from './models';
import { createEmptyMapSlots, loadCustomCityMap, type LoadedCustomMap } from './customMap';
import { SAHARANPUR_LANDMARKS } from './geo';
import { getVehicleCategory, loadSavedProfile, saveProfile, WEATHER_LABELS } from './hudDefaults';
import { deleteStoredFile, deleteStoredFilesByPrefix, loadAllStoredFiles, saveStoredFile } from './modelStore';
import { computeGPSRoute } from './roadGraph';
import { createProceduralTextures, type ProceduralTexturePack } from './textures';
import { disposeWeaponAsset, loadAndSplitWeaponPack, type SplitWeaponAsset } from './weaponPack';
import type {
  CharacterAnimState,
  CustomMapSlotId,
  GamePhase,
  GameSettings,
  HUDSnapshot,
  InputState,
  LoadedModelInfo,
  MapSlotInfo,
  MissionInfo,
  PlayerProfile,
  TimeOfDay,
  VehicleCategory,
  VehicleKind,
} from './types';
import { buildSaharanpurWorld, WORLD_HALF_SIZE, type SaharanpurWorld } from './world';

interface VehicleEntity {
  id: number;
  rig: VehicleRig;
  x: number;
  y: number;
  z: number;
  vy: number;
  yaw: number;
  speed: number;
  velX: number;
  velZ: number;
  slipRatio: number;
  steerAngle: number;
  steeringWheelDeg: number; // Real 540° lock-to-lock wheel (-270..+270)
  hp: number;
  isPlayerOwned: boolean;
  isAI: boolean;
  isPolice: boolean;
  routeIdx: number;
  wpIdx: number;
  pitch: number;
  roll: number;
}

interface NPCEntity {
  group: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  x: number;
  z: number;
  yaw: number;
  routeIdx: number;
  wpIdx: number;
  walkPhase: number;
  fleeTimer: number;
  alive: boolean;
}

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  grow: number;
}

interface GrenadeProj {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuse: number;
}

interface TracerBeam {
  line: THREE.Line;
  life: number;
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export class SaharanpurGameEngine {
  private container: HTMLElement;
  private minimapCanvas: HTMLCanvasElement | null = null;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private sunOffset = new THREE.Vector3(105, 68, 70);
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private textures: ProceduralTexturePack;
  private world: SaharanpurWorld;
  private audio: ProceduralAudio;
  private isSoftwareGl: boolean;
  private disposed = false;
  private frameId = 0;
  private lastTime = 0;
  private elapsed = 0;
  private hudTimer = 0;
  private fpsSamples = 60;

  // Game state
  private phase: GamePhase = 'title';
  private settings: GameSettings;
  private onHUD: (snapshot: HUDSnapshot) => void;
  private onOpenShop?: () => void;
  private onOpenSettings?: () => void;

  // Player state
  private playerRig: CharacterRig;
  private px = 0;
  private py = 0;
  private pz = 24;
  private pvy = 0;
  private pYaw = 0;
  private camYaw = 0;
  private camPitch = 0.24;
  private hp = 100;
  private maxHp = 100;
  private armor = 50;
  private ammo = 30;
  private magSize = 30;
  private reserveAmmo = 180;
  private reloadTimer = 0;
  private fireCooldown = 0;
  private fireRecoil = 0;
  private muzzleTimer = 0;
  private medkits = 3;
  private grenades = 4;
  private healTimer = 0;
  private throwTimer = 0;
  private cash = 12500;
  private wantedLevel = 0;
  private wantedCooldown = 0;
  private crouching = false;
  private prone = false;
  private carrying = false;
  private parachuting = false;
  private airborne = false;
  private footstepTimer = 0;
  private hitFlash = 0;
  private healFlash = 0;
  private screenShake = 0;
  private hitstopTimer = 0;
  private toastMsg: string | null = null;
  private toastTimer = 0;
  private previewAnim: CharacterAnimState | null = null;
  private previewAnimTimer = 0;

  // Profile & Progression
  private profile: PlayerProfile = loadSavedProfile();
  private distanceAccumM = 0;
  private lobbyOrbitYaw = 0.22;

  // Vehicles & Active Car / Fleet Custom Models
  private vehicles: VehicleEntity[] = [];
  private activeVehicle: VehicleEntity | null = null;
  private lobbyVehicleEnt: VehicleEntity | null = null;
  private customCarTemplateFile: File | null = null;
  private customVehicleTemplates: Partial<Record<VehicleCategory, File>> = {};
  private fleetModels: Record<VehicleCategory, LoadedModelInfo> = {
    car: { name: 'UP-11 Scorpio Beast', isCustom: false, triangles: 0, animations: [], mappedParts: [] },
    bike: { name: 'Royal Enfield Bullet 350', isCustom: false, triangles: 0, animations: [], mappedParts: [] },
    auto: { name: 'UP-11 Bajaj RE Auto', isCustom: false, triangles: 0, animations: [], mappedParts: [] },
    bus: { name: 'UP Roadways Express Bus', isCustom: false, triangles: 0, animations: [], mappedParts: [] },
  };
  private nextVehId = 1;
  private sirenTimer = 0;

  // Custom Guns Pack (auto-split into individual weapons + permanently saved + scattered in city)
  private weaponPackName = '';
  private weaponAssets: SplitWeaponAsset[] = [];
  private activeWeaponIndex = 0;
  private equippedWeaponClone: THREE.Object3D | null = null;
  private weaponPickupGroup = new THREE.Group();
  private weaponPickups: Array<{ index: number; mesh: THREE.Object3D; x: number; y: number; z: number; baseY: number }> = [];

  // 4-Slot Custom 3D City Maps (permanently stored in IndexedDB)
  private activeMapSlot: 0 | CustomMapSlotId = 0;
  private customMapFiles: Partial<Record<CustomMapSlotId, File>> = {};
  private customMapInstance: LoadedCustomMap | null = null;
  private mapSlots: MapSlotInfo[] = createEmptyMapSlots(this.profile.mapScaleMultipliers);

  // NPCs
  private npcs: NPCEntity[] = [];

  // VFX pools
  private particles: Particle[] = [];
  private grenadesLive: GrenadeProj[] = [];
  private tracers: TracerBeam[] = [];

  // Mission beacon & duplicate-reward-proof progress tracking
  private currentMissionIdx = 0;
  private missionBeacon: THREE.Group;
  private completedMissions = 0;
  private completedMissionIds = new Set<string>();
  private thunderTimer = 7.5;
  private lastGpsRoute: { points: Array<{ x: number; z: number }>; distanceM: number; streetNames: string[] } = {
    points: [],
    distanceM: 0,
    streetNames: [],
  };
  private gpsRecalcTimer = 0;

  // Input state (keyboard + touch merged)
  private keys = new Set<string>();
  public touchInput: InputState = {
    moveX: 0,
    moveY: 0,
    sprint: false,
    steer: 0,
    gas: 0,
    brake: 0,
    aiming: false,
    firing: false,
    freeLook: false,
    lookDeltaX: 0,
    lookDeltaY: 0,
    horn: false,
  };
  private keyAiming = false;
  private keyFiring = false;
  private pointerLocked = false;
  private draggingCamera = false;
  private lastPtrX = 0;
  private lastPtrY = 0;

  constructor(
    container: HTMLElement,
    initialSettings: GameSettings,
    onHUD: (snapshot: HUDSnapshot) => void,
    hooks?: { onOpenShop?: () => void; onOpenSettings?: () => void },
  ) {
    this.container = container;
    this.settings = initialSettings;
    this.onHUD = onHUD;
    this.onOpenShop = hooks?.onOpenShop;
    this.onOpenSettings = hooks?.onOpenSettings;
    this.audio = new ProceduralAudio();
    this.audio.setMuted(initialSettings.muted);
    this.audio.setVolume(initialSettings.masterVolume);
    // Restore saved cash & completed mission IDs (fixes duplicate reward & lost save bugs!)
    if (typeof this.profile.cash === 'number' && Number.isFinite(this.profile.cash)) {
      this.cash = this.profile.cash;
    }
    if (Array.isArray(this.profile.completedMissionIds)) {
      this.completedMissionIds = new Set(this.profile.completedMissionIds);
      this.completedMissions = this.completedMissionIds.size;
    }

    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl
        ? 1
        : Math.min(
            window.devicePixelRatio || 1,
            initialSettings.graphics === 'ultra'
              ? 2
              : initialSettings.graphics === 'high'
              ? 1.5
              : initialSettings.graphics === 'medium' || initialSettings.graphics === 'balanced'
              ? 1.15
              : 0.85,
          ),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    // Studio RoomEnvironment PMREM for crisp car paint & metallic reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(
      62,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.15,
      900,
    );

    // 3-Point Warm/Cool Lighting Rig
    this.hemiLight = new THREE.HemisphereLight(0x8ecae6, 0x6c584c, 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffdfb4, 2.35);
    this.sunLight.position.set(85, 110, 75);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    const d = 62;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 280;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0x60a5fa, 0.65);
    this.rimLight.position.set(-70, 50, -80);
    this.scene.add(this.rimLight);

    // Textures & World
    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.world = buildSaharanpurWorld(this.textures);
    this.scene.add(this.world.root);

    // Player Hero Character
    this.playerRig = buildHeroCharacter(this.textures);
    this.playerRig.root.position.set(this.px, this.py, this.pz);
    this.scene.add(this.playerRig.root);
    this.scene.add(this.weaponPickupGroup);

    // Mission Waypoint Beacon
    this.missionBeacon = new THREE.Group();
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.4, 2.2, 34, 20, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }),
    );
    beam.position.y = 17;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.2, 3.0, 32),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.14;
    this.missionBeacon.add(beam, ring);
    this.scene.add(this.missionBeacon);
    this.positionMissionBeacon();

    // Spawn Hero Parked Fleet + Lobby Podium Vehicle + AI Traffic across expanded Saharanpur
    this.spawnInitialVehicles();
    this.spawnInitialNPCs();
    this.stageLobbyPodium();

    this.applyTimeOfDay(initialSettings.timeOfDay);

    // Pre-compile shaders on hardware WebGL
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.lastTime = performance.now();
    this.emitHUD();
    void this.hydrateSavedModels();
    this.tick();
  }

  private spawnVehicle(
    kind: VehicleKind,
    x: number,
    z: number,
    yaw: number,
    opts?: { isPlayerOwned?: boolean; isAI?: boolean; isPolice?: boolean; color?: number; routeIdx?: number; wpIdx?: number },
  ): VehicleEntity {
    const rig = buildVehicleMesh(kind, this.textures, opts?.color);
    rig.root.position.set(x, 0, z);
    rig.root.rotation.y = yaw;
    this.scene.add(rig.root);

    const ent: VehicleEntity = {
      id: this.nextVehId++,
      rig,
      x,
      y: 0,
      z,
      vy: 0,
      yaw,
      speed: 0,
      velX: 0,
      velZ: 0,
      slipRatio: 0,
      steerAngle: 0,
      steeringWheelDeg: 0,
      hp: kind === 'suv' || kind === 'police' ? 140 : 100,
      isPlayerOwned: !!opts?.isPlayerOwned,
      isAI: !!opts?.isAI,
      isPolice: !!opts?.isPolice,
      routeIdx: opts?.routeIdx ?? 0,
      wpIdx: opts?.wpIdx ?? 0,
      pitch: 0,
      roll: 0,
    };
    this.vehicles.push(ent);
    return ent;
  }

  private defaultColorForKind(kind: VehicleKind): number {
    if (kind === 'suv') return 0x991b1b;
    if (kind === 'police') return 0xf8fafc;
    if (kind === 'sports') return 0xb91c1c; // Photo-matched glossy candy crimson-red supercar
    if (kind === 'sedan') return 0x0d1118; // Photo-matched glossy jet-black stealth hypercar
    if (kind === 'auto') return 0x15803d;
    if (kind === 'bike') return 0x0d1118; // Photo-matched gloss-black Bullet 350
    if (kind === 'bus') return 0xfff7ed;
    return 0xf1f5f9;
  }

  private stageLobbyPodium(): void {
    const sel = this.profile.selectedVehicleKind || 'suv';
    this.px = -1.25;
    this.py = 0.08;
    this.pz = 24.4;
    this.pYaw = 0.16;
    this.playerRig.root.position.set(this.px, this.py, this.pz);
    this.playerRig.root.rotation.y = this.pYaw;

    if (this.lobbyVehicleEnt) {
      const vx = sel === 'bus' ? 4.4 : sel === 'bike' ? 1.55 : 2.35;
      const vz = sel === 'bus' ? 21.6 : 22.8;
      this.lobbyVehicleEnt.x = vx;
      this.lobbyVehicleEnt.y = 0.08;
      this.lobbyVehicleEnt.z = vz;
      this.lobbyVehicleEnt.yaw = sel === 'bus' ? -0.58 : -0.42;
      this.lobbyVehicleEnt.speed = 0;
      this.lobbyVehicleEnt.velX = 0;
      this.lobbyVehicleEnt.velZ = 0;
      this.lobbyVehicleEnt.rig.root.position.set(vx, 0.08, vz);
      this.lobbyVehicleEnt.rig.root.rotation.y = this.lobbyVehicleEnt.yaw;
      this.lobbyVehicleEnt.rig.root.visible = true;
    }
  }

  private spawnInitialVehicles(): void {
    // 1. Selected Hero Podium Vehicle right on Ghanta Ghar sunset turntable!
    const selKind = this.profile.selectedVehicleKind || 'suv';
    this.lobbyVehicleEnt = this.spawnVehicle(selKind, 2.35, 22.8, -0.42, {
      isPlayerOwned: true,
      color: this.defaultColorForKind(selKind),
    });
    this.fleetModels[getVehicleCategory(selKind)] = this.lobbyVehicleEnt.rig.info;

    // 2. Diverse parked starter fleet across Ghanta Ghar & Malhipur Road
    if (selKind !== 'sports') {
      this.spawnVehicle('sports', 10, 46, -0.4, { isPlayerOwned: true, color: 0xea580c });
    }
    if (selKind !== 'auto') {
      const autoEnt = this.spawnVehicle('auto', -12, 32, 0.35, { isPlayerOwned: true });
      this.fleetModels.auto = autoEnt.rig.info;
    }
    if (selKind !== 'bike') {
      const bikeEnt = this.spawnVehicle('bike', -8.5, 24.5, 0.25, { isPlayerOwned: true, color: 0x0f172a });
      this.fleetModels.bike = bikeEnt.rig.info;
    }
    if (selKind !== 'bus') {
      // Iconic UP Roadways Express Bus parked near Malhipur Road Bus Shelter!
      const busEnt = this.spawnVehicle('bus', 112, 190, Math.PI / 2, { isPlayerOwned: true });
      this.fleetModels.bus = busEnt.rig.info;
    }
    if (selKind !== 'suv') {
      const suvEnt = this.spawnVehicle('suv', 9.5, 30, -0.1, { isPlayerOwned: true, color: 0x991b1b });
      this.fleetModels.car = suvEnt.rig.info;
    }
    this.spawnVehicle('sedan', 28, -12, Math.PI / 2, { isPlayerOwned: true, color: 0xf1f5f9 });
    // UP Police Interceptor cruising near Police Line & roundabout
    this.spawnVehicle('police', -30, 58, Math.PI / 2, { isAI: true, isPolice: true, routeIdx: 1, wpIdx: 1 });
    this.spawnVehicle('police', -165, 178, 0, { isAI: true, isPolice: true, routeIdx: 2, wpIdx: 0 });

    // 3. AI Traffic across Inner, Outer (±120m) & Arterial (±218m) loops including Bikes & Bus!
    const trafficKinds: VehicleKind[] = ['sedan', 'auto', 'suv', 'sports', 'bike', 'bus', 'auto', 'bike', 'sedan'];
    const trafficColors = [0xf8fafc, 0x15803d, 0x1d4ed8, 0xf59e0b, 0xb91c1c, 0xfff7ed, 0x15803d, 0x0284c7, 0x64748b];
    for (let i = 0; i < trafficKinds.length; i++) {
      const rIdx = i % this.world.trafficRoutes.length;
      const route = this.world.trafficRoutes[rIdx];
      const wpIdx = i % route.points.length;
      const pt = route.points[wpIdx];
      this.spawnVehicle(trafficKinds[i], pt.x, pt.z, 0, {
        isAI: true,
        color: trafficColors[i],
        routeIdx: rIdx,
        wpIdx: (wpIdx + 1) % route.points.length,
      });
    }
  }

  private spawnInitialNPCs(): void {
    const shirts = [0xe11d48, 0x0284c7, 0x16a34a, 0xd97706, 0x9333ea, 0xf8fafc, 0xf97316];
    const pants = [0x1e293b, 0x334155, 0x3f3f46, 0x1e3a8a, 0x44403c];
    for (let i = 0; i < 15; i++) {
      const rIdx = i % this.world.sidewalkRoutes.length;
      const route = this.world.sidewalkRoutes[rIdx];
      const wpIdx = i % route.points.length;
      const p0 = route.points[wpIdx];
      const npcMesh = buildNPCMesh(shirts[i % shirts.length], pants[i % pants.length]);
      const ox = (Math.random() - 0.5) * 3;
      const oz = (Math.random() - 0.5) * 3;
      npcMesh.group.position.set(p0.x + ox, 0, p0.z + oz);
      this.scene.add(npcMesh.group);
      this.npcs.push({
        ...npcMesh,
        x: p0.x + ox,
        z: p0.z + oz,
        yaw: 0,
        routeIdx: rIdx,
        wpIdx: (wpIdx + 1) % route.points.length,
        walkPhase: Math.random() * Math.PI * 2,
        fleeTimer: 0,
        alive: true,
      });
    }
  }

  private positionMissionBeacon(): void {
    const m = this.world.missionPositions[this.currentMissionIdx % this.world.missionPositions.length];
    if (m) {
      this.missionBeacon.position.set(m.x, 0, m.z);
    }
  }

  // === Public API for React UI ===

  public setMinimapCanvas(canvas: HTMLCanvasElement | null): void {
    this.minimapCanvas = canvas;
  }

  public startGame(missionIdx?: number): void {
    this.audio.unlock();
    this.audio.playClick();
    if (this.phase === 'wasted') {
      this.respawnPlayer();
    }
    if (typeof missionIdx === 'number') {
      this.currentMissionIdx = missionIdx % this.world.missionPositions.length;
      this.positionMissionBeacon();
    }
    this.camYaw = Math.PI; // Behind hero looking out at Delhi Rd / Saharanpur
    this.camPitch = 0.22;
    this.phase = 'playing';
    this.showToast('Welcome to Saharanpur VI · Ghanta Ghar Chowk');
    this.emitHUD();
  }

  public selectMission(idx: number): void {
    this.audio.unlock();
    this.audio.playClick();
    this.currentMissionIdx = ((idx % this.world.missionPositions.length) + this.world.missionPositions.length) % this.world.missionPositions.length;
    this.positionMissionBeacon();
    const m = this.world.missionPositions[this.currentMissionIdx];
    if (m) this.showToast(`Waypoint set: ${m.title}`);
    this.emitHUD();
  }

  public updateProfileName(name: string): void {
    const cleaned = name.trim().slice(0, 20) || 'UP-11 Rider';
    this.profile = { ...this.profile, name: cleaned };
    saveProfile(this.profile);
    this.emitHUD();
  }

  private awardXp(amount: number): void {
    let xp = this.profile.xp + amount;
    let level = this.profile.level;
    while (xp >= 500) {
      xp -= 500;
      level++;
      this.showToast(`LEVEL UP! You reached Level ${level}`);
    }
    this.profile = { ...this.profile, xp, level };
    saveProfile(this.profile);
  }

  public async selectLobbyVehicle(kind: VehicleKind): Promise<void> {
    this.audio.unlock();
    this.audio.playClick();
    this.profile = { ...this.profile, selectedVehicleKind: kind };
    saveProfile(this.profile);

    const cat = getVehicleCategory(kind);
    const customFile = this.customVehicleTemplates[cat];

    if (this.lobbyVehicleEnt) {
      this.scene.remove(this.lobbyVehicleEnt.rig.root);
    } else {
      this.lobbyVehicleEnt = this.spawnVehicle(kind, 2.35, 22.8, -0.42, { isPlayerOwned: true });
      this.stageLobbyPodium();
      this.emitHUD();
      return;
    }

    const newRig = customFile
      ? await loadCustomVehicleGLB(customFile, this.textures, cat)
      : buildVehicleMesh(kind, this.textures, this.defaultColorForKind(kind));
    this.lobbyVehicleEnt.rig = newRig;
    this.fleetModels[cat] = newRig.info;
    this.scene.add(newRig.root);
    this.stageLobbyPodium();
    this.showToast(`Equipped ${newRig.info.name}`);
    this.emitHUD();
  }

  public setPaused(paused: boolean): void {
    if (this.phase === 'title' || this.phase === 'wasted') return;
    this.phase = paused ? 'paused' : 'playing';
    this.emitHUD();
  }

  public respawnPlayer(): void {
    this.hp = this.maxHp;
    this.armor = 50;
    this.wantedLevel = 0;
    this.activeVehicle = null;
    this.px = 0;
    this.py = 0;
    this.pz = 24;
    this.pvy = 0;
    this.parachuting = false;
    this.crouching = false;
    this.prone = false;
    this.playerRig.root.visible = true;
    this.phase = 'playing';
    this.showToast('Respawned at Ghanta Ghar Chowk');
    this.emitHUD();
  }

  public updateSettings(next: GameSettings): void {
    const todChanged = next.timeOfDay !== this.settings.timeOfDay;
    const gfxChanged = next.graphics !== this.settings.graphics;
    this.settings = next;
    this.audio.setMuted(next.muted);
    this.audio.setVolume(next.masterVolume);
    if (todChanged) this.applyTimeOfDay(next.timeOfDay);
    if (gfxChanged) {
      const ratio = this.isSoftwareGl
        ? 1
        : Math.min(
            window.devicePixelRatio || 1,
            next.graphics === 'ultra'
              ? 2
              : next.graphics === 'high'
              ? 1.5
              : next.graphics === 'medium' || next.graphics === 'balanced'
              ? 1.15
              : 0.85,
          );
      this.renderer.setPixelRatio(ratio);
      this.renderer.shadowMap.enabled = !this.isSoftwareGl && next.graphics !== 'low';
      this.showToast(`Graphics Quality: ${next.graphics.toUpperCase()}`);
    }
    this.emitHUD();
  }

  private applyTimeOfDay(tod: TimeOfDay): void {
    const rainStrength = tod === 'monsoon' ? 1.0 : tod === 'heavy_rain' ? 0.78 : tod === 'rain' ? 0.45 : 0;
    this.audio.setRainIntensity(rainStrength);

    if (tod === 'morning') {
      this.scene.background = new THREE.Color(0xfde6c4);
      this.scene.fog = new THREE.FogExp2(0xfde6c4, 0.0029);
      this.sunLight.color.setHex(0xffe6bd);
      this.sunLight.intensity = 2.1;
      this.sunOffset.set(-95, 58, 75);
      this.hemiLight.color.setHex(0xc8e4ff);
      this.hemiLight.groundColor.setHex(0x7c6750);
      this.hemiLight.intensity = 0.82;
      this.renderer.toneMappingExposure = 1.05;
    } else if (tod === 'afternoon' || tod === 'day') {
      this.scene.background = new THREE.Color(0x87c5eb);
      this.scene.fog = new THREE.FogExp2(0xbde0f6, 0.0022);
      this.sunLight.color.setHex(0xfff5e4);
      this.sunLight.intensity = 2.55;
      this.sunOffset.set(70, 140, 55);
      this.hemiLight.color.setHex(0xbde0fe);
      this.hemiLight.groundColor.setHex(0x7c6a58);
      this.hemiLight.intensity = 0.95;
      this.renderer.toneMappingExposure = 1.02;
    } else if (tod === 'sunset') {
      this.scene.background = new THREE.Color(0xea7a48);
      this.scene.fog = new THREE.FogExp2(0xe28352, 0.0031);
      this.sunLight.color.setHex(0xffa45b);
      this.sunLight.intensity = 1.95;
      this.sunOffset.set(125, 24, 55);
      this.hemiLight.color.setHex(0x6b7fa6);
      this.hemiLight.groundColor.setHex(0x523120);
      this.hemiLight.intensity = 0.72;
      this.renderer.toneMappingExposure = 1.1;
    } else if (tod === 'cloudy') {
      this.scene.background = new THREE.Color(0xa8b5c2);
      this.scene.fog = new THREE.FogExp2(0xa8b5c2, 0.0034);
      this.sunLight.color.setHex(0xe2e8f0);
      this.sunLight.intensity = 1.35;
      this.sunOffset.set(45, 110, 40);
      this.hemiLight.color.setHex(0xcbd5e1);
      this.hemiLight.groundColor.setHex(0x52525b);
      this.hemiLight.intensity = 0.88;
      this.renderer.toneMappingExposure = 1.05;
    } else if (tod === 'fog') {
      this.scene.background = new THREE.Color(0xdbe2ea);
      this.scene.fog = new THREE.FogExp2(0xd4dce6, 0.0092);
      this.sunLight.color.setHex(0xe2e8f0);
      this.sunLight.intensity = 1.05;
      this.sunOffset.set(40, 80, 30);
      this.hemiLight.color.setHex(0xe2e8f0);
      this.hemiLight.groundColor.setHex(0x64748b);
      this.hemiLight.intensity = 0.9;
      this.renderer.toneMappingExposure = 1.0;
    } else if (tod === 'rain' || tod === 'heavy_rain' || tod === 'monsoon') {
      const dark = tod === 'monsoon';
      this.scene.background = new THREE.Color(dark ? 0x263241 : 0x526578);
      this.scene.fog = new THREE.FogExp2(dark ? 0x2b3a4b : 0x5d7085, dark ? 0.0068 : 0.0046);
      this.sunLight.color.setHex(0x94a3b8);
      this.sunLight.intensity = dark ? 0.85 : 1.15;
      this.sunOffset.set(-20, 90, -25);
      this.hemiLight.color.setHex(0x64748b);
      this.hemiLight.groundColor.setHex(0x1e293b);
      this.hemiLight.intensity = dark ? 0.65 : 0.78;
      this.renderer.toneMappingExposure = dark ? 1.16 : 1.08;
    } else if (tod === 'night') {
      this.scene.background = new THREE.Color(0x0b1324);
      this.scene.fog = new THREE.FogExp2(0x16243d, 0.0038);
      this.sunLight.color.setHex(0x93c5fd);
      this.sunLight.intensity = 0.65;
      this.sunOffset.set(-55, 95, -45);
      this.hemiLight.color.setHex(0x334155);
      this.hemiLight.groundColor.setHex(0x1e1b18);
      this.hemiLight.intensity = 0.55;
      this.renderer.toneMappingExposure = 1.18;
    } else {
      // Golden Hour Saharanpur (default)
      this.scene.background = new THREE.Color(0xe8b482);
      this.scene.fog = new THREE.FogExp2(0xe2b184, 0.0027);
      this.sunLight.color.setHex(0xffc98b);
      this.sunLight.intensity = 2.4;
      this.sunOffset.set(105, 68, 70);
      this.hemiLight.color.setHex(0x90caf9);
      this.hemiLight.groundColor.setHex(0x7a543c);
      this.hemiLight.intensity = 0.85;
      this.renderer.toneMappingExposure = 1.08;
    }
    this.sunLight.position.copy(this.sunOffset);
  }

  // === Permanent IndexedDB Model Restoration ===
  private async hydrateSavedModels(): Promise<void> {
    const records = await loadAllStoredFiles();
    if (!records.length) return;
    let restoredCount = 0;

    // 1. Restore custom character model first so saved animation clips attach cleanly
    const charRec = records.find((r) => r.key === 'character');
    if (charRec) {
      try {
        const newRig = await loadCustomCharacterGLB(charRec.file, this.textures);
        this.scene.remove(this.playerRig.root);
        this.playerRig = newRig;
        this.playerRig.root.position.set(this.px, this.py, this.pz);
        this.playerRig.root.rotation.y = this.pYaw;
        this.playerRig.root.visible = !this.activeVehicle;
        this.scene.add(this.playerRig.root);
        restoredCount++;
      } catch {
        // Skip corrupt saved file gracefully without crashing boot
      }
    }

    // 2. Restore saved Mixamo animation clips onto active character rig
    for (const rec of records) {
      if (!rec.key.startsWith('anim:')) continue;
      const slot = rec.key.slice(5) as CharacterAnimState;
      try {
        await loadCustomAnimationClipGLB(this.playerRig, rec.file, slot);
        restoredCount++;
      } catch {
        // Ignore clip mismatch if rig changed
      }
    }

    // 3. Restore all permanently saved vehicle models (car / bike / auto / bus)
    const validCats: VehicleCategory[] = ['car', 'bike', 'auto', 'bus'];
    for (const rec of records) {
      if (!rec.key.startsWith('vehicle:')) continue;
      const cat = rec.key.slice(8) as VehicleCategory;
      if (!validCats.includes(cat)) continue;
      try {
        this.customVehicleTemplates[cat] = rec.file;
        if (cat === 'car') this.customCarTemplateFile = rec.file;
        const newRig = await loadCustomVehicleGLB(rec.file, this.textures, cat);
        this.fleetModels[cat] = newRig.info;
        const target =
          (this.activeVehicle && getVehicleCategory(this.activeVehicle.rig.kind) === cat ? this.activeVehicle : null) ||
          (this.lobbyVehicleEnt && getVehicleCategory(this.lobbyVehicleEnt.rig.kind) === cat ? this.lobbyVehicleEnt : null) ||
          this.vehicles.find((v) => getVehicleCategory(v.rig.kind) === cat && v.isPlayerOwned) ||
          this.vehicles.find((v) => getVehicleCategory(v.rig.kind) === cat);
        if (target) {
          this.scene.remove(target.rig.root);
          newRig.root.position.set(target.x, target.y, target.z);
          newRig.root.rotation.y = target.yaw;
          target.rig = newRig;
          target.isPlayerOwned = true;
          target.isAI = false;
          this.scene.add(newRig.root);
        }
        restoredCount++;
      } catch {
        // Skip corrupt saved vehicle gracefully
      }
    }

    // 4. Restore 4-slot permanently saved custom city maps (metadata + auto-load active slot)
    const validSlots: CustomMapSlotId[] = [1, 2, 3, 4];
    for (const rec of records) {
      if (!rec.key.startsWith('map:')) continue;
      const slotNum = Number(rec.key.slice(4)) as CustomMapSlotId;
      if (!validSlots.includes(slotNum)) continue;
      this.customMapFiles[slotNum] = rec.file;
      const mult = this.profile.mapScaleMultipliers?.[slotNum] ?? 1.0;
      this.mapSlots = this.mapSlots.map((s) =>
        s.slot === slotNum ? { ...s, fileName: rec.file.name, isLoaded: true, scaleMultiplier: mult } : s,
      );
      restoredCount++;
    }

    const savedSlot = this.profile.activeMapSlot ?? 0;
    if (savedSlot !== 0 && this.customMapFiles[savedSlot]) {
      try {
        await this.activateMapSlot(savedSlot, true);
      } catch {
        this.activeMapSlot = 0;
      }
    }

    // 5. Restore permanently saved Guns Pack & auto-split into individual weapons + world pickups
    const weaponRec = records.find((r) => r.key === 'weaponPack');
    if (weaponRec) {
      try {
        await this.applyWeaponPackFile(weaponRec.file, true);
        restoredCount++;
      } catch {
        // Ignore corrupt saved weapon pack
      }
    }

    if (restoredCount > 0) {
      if (this.phase === 'title') {
        this.stageLobbyPodium();
      }
      this.showToast(`Restored ${restoredCount} permanently saved model(s)`);
      this.emitHUD();
    }
  }

  // === 4-Slot Custom City Map API (.FBX / .GLB / .GLTF saved permanently) ===
  private getActiveGroundHeight(x: number, z: number): number {
    if (this.activeMapSlot !== 0 && this.customMapInstance) {
      return this.customMapInstance.getGroundHeight(x, z);
    }
    return this.world.getGroundHeight(x, z);
  }

  public async uploadCustomMap(slot: CustomMapSlotId, file: File): Promise<string> {
    this.audio.unlock();
    const scaleMult = this.profile.mapScaleMultipliers?.[slot] ?? 1.0;
    const loaded = await loadCustomCityMap(slot, file, scaleMult);

    this.customMapFiles[slot] = file;
    void saveStoredFile(`map:${slot}`, file);

    this.mapSlots = this.mapSlots.map((s) => (s.slot === slot ? loaded.info : s));
    this.applyLoadedCustomMapInstance(slot, loaded);

    this.showToast(`Saved ${loaded.info.label}: ${file.name}`);
    this.emitHUD();
    return `${file.name} (${loaded.info.triangles.toLocaleString()} tris · ${loaded.info.groundMeshCount} ground · ${loaded.info.colliderCount} colliders)`;
  }

  public async activateMapSlot(slot: 0 | CustomMapSlotId, silent = false): Promise<void> {
    this.audio.unlock();
    if (slot === 0) {
      if (this.customMapInstance) {
        this.scene.remove(this.customMapInstance.root);
        this.customMapInstance.dispose();
        this.customMapInstance = null;
      }
      this.activeMapSlot = 0;
      this.world.root.visible = true;
      this.profile = { ...this.profile, activeMapSlot: 0 };
      saveProfile(this.profile);
      this.px = 0;
      this.pz = 24;
      this.py = this.world.getGroundHeight(this.px, this.pz);
      this.playerRig.root.position.set(this.px, this.py, this.pz);
      if (this.phase === 'title') this.stageLobbyPodium();
      if (!silent) this.showToast('Active Map: Default Saharanpur');
      this.emitHUD();
      return;
    }

    const file = this.customMapFiles[slot];
    if (!file) {
      throw new Error(`Map Slot ${slot} is empty. Upload a .FBX or .GLB map first.`);
    }
    const scaleMult = this.profile.mapScaleMultipliers?.[slot] ?? 1.0;
    const loaded = await loadCustomCityMap(slot, file, scaleMult);
    this.mapSlots = this.mapSlots.map((s) => (s.slot === slot ? loaded.info : s));
    this.applyLoadedCustomMapInstance(slot, loaded);
    if (!silent) this.showToast(`Active Map: ${loaded.info.label} (${file.name})`);
    this.emitHUD();
  }

  private applyLoadedCustomMapInstance(slot: CustomMapSlotId, loaded: LoadedCustomMap): void {
    if (this.customMapInstance) {
      this.scene.remove(this.customMapInstance.root);
      this.customMapInstance.dispose();
    }
    this.customMapInstance = loaded;
    this.activeMapSlot = slot;
    this.world.root.visible = false;
    this.scene.add(loaded.root);

    this.profile = { ...this.profile, activeMapSlot: slot };
    saveProfile(this.profile);

    // Place player & active vehicle cleanly onto the custom map surface near origin
    this.activeVehicle = null;
    this.px = 0;
    this.pz = 0;
    this.py = loaded.getGroundHeight(0, 0) + 0.12;
    this.pvy = 0;
    this.playerRig.root.visible = true;
    this.playerRig.root.position.set(this.px, this.py, this.pz);

    if (this.lobbyVehicleEnt) {
      const ly = loaded.getGroundHeight(4.5, 2.5);
      this.lobbyVehicleEnt.x = 4.5;
      this.lobbyVehicleEnt.z = 2.5;
      this.lobbyVehicleEnt.y = ly;
      this.lobbyVehicleEnt.rig.root.position.set(4.5, ly, 2.5);
    }
  }

  public deleteCustomMapSlot(slot: CustomMapSlotId): void {
    delete this.customMapFiles[slot];
    void deleteStoredFile(`map:${slot}`);
    const nextMults = { ...(this.profile.mapScaleMultipliers || {}) };
    delete nextMults[slot];
    this.profile = { ...this.profile, mapScaleMultipliers: nextMults };
    saveProfile(this.profile);
    this.mapSlots = this.mapSlots.map((s) =>
      s.slot === slot
        ? {
            slot,
            label: `Map Slot ${slot}`,
            fileName: 'Empty Slot',
            isLoaded: false,
            triangles: 0,
            groundMeshCount: 0,
            colliderCount: 0,
            scaleMultiplier: 1.0,
            radiusM: 0,
          }
        : s,
    );
    if (this.activeMapSlot === slot) {
      void this.activateMapSlot(0, true);
    }
    this.showToast(`Cleared Map Slot ${slot}`);
    this.emitHUD();
  }

  public async setCustomMapScale(slot: CustomMapSlotId, scale: number): Promise<void> {
    const safe = THREE.MathUtils.clamp(scale, 0.25, 4.0);
    const nextMults = { ...(this.profile.mapScaleMultipliers || {}), [slot]: safe };
    this.profile = { ...this.profile, mapScaleMultipliers: nextMults };
    saveProfile(this.profile);
    this.mapSlots = this.mapSlots.map((s) => (s.slot === slot ? { ...s, scaleMultiplier: safe } : s));
    if (this.activeMapSlot === slot && this.customMapFiles[slot]) {
      await this.activateMapSlot(slot, true);
      this.showToast(`Map Slot ${slot} scaled to ${safe.toFixed(2)}×`);
    }
    this.emitHUD();
  }

  // === Custom GLB / FBX Loading (Saved Permanently to IndexedDB) ===
  public async loadCharacterModel(file: File): Promise<string> {
    this.audio.unlock();
    const newRig = await loadCustomCharacterGLB(file, this.textures);
    this.scene.remove(this.playerRig.root);
    this.playerRig = newRig;
    this.playerRig.root.position.set(this.px, this.py, this.pz);
    this.playerRig.root.rotation.y = this.pYaw;
    this.playerRig.root.visible = !this.activeVehicle || this.settings.cameraMode !== 'fpp';
    this.scene.add(this.playerRig.root);
    this.attachActiveWeaponToPlayer();
    void saveStoredFile('character', file);
    this.showToast(`Saved Character: ${file.name}`);
    this.emitHUD();
    return `${file.name} (${newRig.info.triangles} tris, ${newRig.info.animations.length} anims)`;
  }

  public resetCharacterModel(): void {
    this.scene.remove(this.playerRig.root);
    this.playerRig = buildHeroCharacter(this.textures);
    this.playerRig.root.position.set(this.px, this.py, this.pz);
    this.playerRig.root.visible = !this.activeVehicle || this.settings.cameraMode !== 'fpp';
    this.scene.add(this.playerRig.root);
    this.attachActiveWeaponToPlayer();
    void deleteStoredFile('character');
    void deleteStoredFilesByPrefix('anim:');
    this.showToast('Restored Built-in Ultra High-Poly Hero');
    this.emitHUD();
  }

  // === Custom Multi-Gun Pack Auto-Splitter + Permanent Save + World Pickups ===
  private async applyWeaponPackFile(file: File, silent = false): Promise<string> {
    const res = await loadAndSplitWeaponPack(file);
    this.clearWeaponPackState();
    this.weaponPackName = res.fileName;
    this.weaponAssets = res.weapons;
    this.activeWeaponIndex = 0;
    this.attachActiveWeaponToPlayer();
    this.rebuildWeaponPickups();
    if (!silent) {
      this.showToast(`Guns Pack: ${res.weapons.length} weapons split & placed in city`);
    }
    return `${res.fileName} (${res.weapons.length} guns · ${res.totalTriangles.toLocaleString()} tris)`;
  }

  public async loadWeaponPack(file: File): Promise<string> {
    this.audio.unlock();
    const msg = await this.applyWeaponPackFile(file, false);
    void saveStoredFile('weaponPack', file);
    this.emitHUD();
    return msg;
  }

  public resetWeaponPack(): void {
    this.clearWeaponPackState();
    void deleteStoredFile('weaponPack');
    this.showToast('Restored Built-in Rifle');
    this.emitHUD();
  }

  private clearWeaponPackState(): void {
    if (this.equippedWeaponClone && this.equippedWeaponClone.parent) {
      this.equippedWeaponClone.parent.remove(this.equippedWeaponClone);
    }
    this.equippedWeaponClone = null;
    while (this.weaponPickupGroup.children.length > 0) {
      const ch = this.weaponPickupGroup.children[0];
      this.weaponPickupGroup.remove(ch);
    }
    this.weaponPickups = [];
    for (const w of this.weaponAssets) {
      disposeWeaponAsset(w);
    }
    this.weaponAssets = [];
    this.weaponPackName = '';
    this.activeWeaponIndex = 0;
  }

  public selectWeaponIndex(idx: number): void {
    if (!this.weaponAssets.length) return;
    const clamped = ((idx % this.weaponAssets.length) + this.weaponAssets.length) % this.weaponAssets.length;
    if (clamped === this.activeWeaponIndex && this.equippedWeaponClone) return;
    this.activeWeaponIndex = clamped;
    this.attachActiveWeaponToPlayer();
    this.audio.playWeaponSwitch();
    this.showToast(`Equipped: ${this.weaponAssets[clamped].name}`);
    this.emitHUD();
  }

  private attachActiveWeaponToPlayer(): void {
    if (this.equippedWeaponClone && this.equippedWeaponClone.parent) {
      this.equippedWeaponClone.parent.remove(this.equippedWeaponClone);
    }
    this.equippedWeaponClone = null;

    if (!this.weaponAssets.length) return;
    const asset = this.weaponAssets[this.activeWeaponIndex] || this.weaponAssets[0];
    if (!asset) return;

    const clone = asset.mesh.clone(true);
    if (this.playerRig.weapon) {
      // Hide built-in gun geometry children but keep muzzleFlash visible!
      for (const ch of this.playerRig.weapon.children) {
        if (ch !== this.playerRig.muzzleFlash) ch.visible = false;
      }
      clone.position.set(0, 0.02, 0.24);
      this.playerRig.weapon.add(clone);
      this.equippedWeaponClone = clone;
    } else if (this.playerRig.rightForearm) {
      clone.position.set(0, -0.26, 0.16);
      this.playerRig.rightForearm.add(clone);
      this.equippedWeaponClone = clone;
    } else {
      // Custom skeletal rig fallback: find RightHand bone if present
      let handBone: THREE.Object3D | null = null;
      this.playerRig.root.traverse((o) => {
        if (!handBone && /righthand|hand_r|r_hand/i.test(o.name)) {
          handBone = o;
        }
      });
      if (handBone) {
        clone.position.set(0, 0.08, 0.12);
        (handBone as THREE.Object3D).add(clone);
      } else {
        clone.position.set(0.28, 1.05, 0.36);
        this.playerRig.bodyGroup.add(clone);
      }
      this.equippedWeaponClone = clone;
    }
  }

  private rebuildWeaponPickups(): void {
    while (this.weaponPickupGroup.children.length > 0) {
      this.weaponPickupGroup.remove(this.weaponPickupGroup.children[0]);
    }
    this.weaponPickups = [];
    if (!this.weaponAssets.length) return;

    // Scatter every individual gun across key Saharanpur landmarks + near spawn so all guns are accessible!
    const anchors: Array<{ x: number; z: number }> = [
      { x: -3.5, z: 20.5 },
      { x: 4.5, z: 21.0 },
      { x: -8.5, z: 14.0 },
      { x: 9.5, z: 16.0 },
      ...SAHARANPUR_LANDMARKS.map((lm) => ({ x: lm.x + 4.2, z: lm.z + 4.2 })),
    ];

    const ringGeo = new THREE.RingGeometry(0.62, 0.86, 28);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
    });

    this.weaponAssets.forEach((asset, i) => {
      const anchor = anchors[i % anchors.length];
      const offsetAngle = Math.floor(i / anchors.length) * 1.4;
      const offsetDist = Math.floor(i / anchors.length) * 2.2;
      const px = anchor.x + Math.cos(offsetAngle) * offsetDist;
      const pz = anchor.z + Math.sin(offsetAngle) * offsetDist;
      const gy = this.getActiveGroundHeight(px, pz);

      const holder = new THREE.Group();
      holder.position.set(px, gy, pz);

      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.08;
      holder.add(ring);

      const gunDisplay = asset.mesh.clone(true);
      gunDisplay.position.y = 1.05;
      gunDisplay.scale.multiplyScalar(1.35);
      holder.add(gunDisplay);

      this.weaponPickupGroup.add(holder);
      this.weaponPickups.push({ index: i, mesh: gunDisplay, x: px, y: gy, z: pz, baseY: 1.05 });
    });
  }

  private updateWeaponPickups(dt: number): void {
    if (!this.weaponPickups.length) return;
    const t = this.elapsed;
    for (let i = 0; i < this.weaponPickups.length; i++) {
      const p = this.weaponPickups[i];
      p.mesh.rotation.y += dt * 1.45;
      p.mesh.position.y = p.baseY + Math.sin(t * 2.4 + i * 0.9) * 0.14;
      if (!this.activeVehicle && Math.hypot(this.px - p.x, this.pz - p.z) < 1.85) {
        if (this.activeWeaponIndex !== p.index) {
          this.selectWeaponIndex(p.index);
        }
      }
    }
  }

  public togglePointerLock(): void {
    const el = this.renderer.domElement;
    if (document.pointerLockElement === el) {
      document.exitPointerLock?.();
      this.pointerLocked = false;
      this.showToast('Mouse Free-Look Unlocked (` key)');
    } else {
      el.requestPointerLock?.();
      this.showToast('Mouse Free-Look Locked (` key to unlock)');
    }
    this.emitHUD();
  }

  public async loadVehicleCategoryModel(category: VehicleCategory, file: File): Promise<string> {
    this.audio.unlock();
    this.customVehicleTemplates[category] = file;
    if (category === 'car') this.customCarTemplateFile = file;
    const newRig = await loadCustomVehicleGLB(file, this.textures, category);
    this.fleetModels[category] = newRig.info;

    // Replace active matching vehicle OR lobby podium vehicle if matching category
    const matchesLobby = this.lobbyVehicleEnt && getVehicleCategory(this.lobbyVehicleEnt.rig.kind) === category;
    const target =
      (this.activeVehicle && getVehicleCategory(this.activeVehicle.rig.kind) === category ? this.activeVehicle : null) ||
      (matchesLobby ? this.lobbyVehicleEnt : null) ||
      this.vehicles.find((v) => getVehicleCategory(v.rig.kind) === category && v.isPlayerOwned) ||
      this.vehicles.find((v) => getVehicleCategory(v.rig.kind) === category);

    if (target) {
      this.scene.remove(target.rig.root);
      newRig.root.position.set(target.x, target.y, target.z);
      newRig.root.rotation.y = target.yaw;
      target.rig = newRig;
      target.isPlayerOwned = true;
      target.isAI = false;
      this.scene.add(newRig.root);
    }
    if (this.phase === 'title') {
      await this.selectLobbyVehicle(category === 'car' ? 'suv' : category);
    }
    void saveStoredFile(`vehicle:${category}`, file);
    const wMsg = newRig.info.wheelCount ? `, ${newRig.info.wheelCount} wheels auto-rigged` : '';
    this.showToast(`Saved ${category.toUpperCase()}: ${file.name}${wMsg}`);
    this.emitHUD();
    return `${file.name} (${newRig.info.triangles} tris${wMsg})`;
  }

  public resetVehicleCategoryModel(category: VehicleCategory): void {
    delete this.customVehicleTemplates[category];
    if (category === 'car') this.customCarTemplateFile = null;
    void deleteStoredFile(`vehicle:${category}`);
    const defaultKind: VehicleKind = category === 'car' ? 'suv' : category;
    const target =
      (this.activeVehicle && getVehicleCategory(this.activeVehicle.rig.kind) === category ? this.activeVehicle : null) ||
      (this.lobbyVehicleEnt && getVehicleCategory(this.lobbyVehicleEnt.rig.kind) === category ? this.lobbyVehicleEnt : null) ||
      this.vehicles.find((v) => getVehicleCategory(v.rig.kind) === category);

    if (target) {
      this.scene.remove(target.rig.root);
      const rig = buildVehicleMesh(defaultKind, this.textures, this.defaultColorForKind(defaultKind));
      rig.root.position.set(target.x, target.y, target.z);
      rig.root.rotation.y = target.yaw;
      target.rig = rig;
      this.fleetModels[category] = rig.info;
      this.scene.add(rig.root);
    }
    this.showToast(`Restored Built-in ${category.toUpperCase()} model`);
    this.emitHUD();
  }

  public async loadCarModel(file: File): Promise<string> {
    return this.loadVehicleCategoryModel('car', file);
  }

  public resetCarModel(): void {
    this.resetVehicleCategoryModel('car');
  }

  public testCharacterAnimation(anim: CharacterAnimState): void {
    this.previewAnim = anim;
    this.previewAnimTimer = 2.6;
    this.showToast(`Previewing Animation: ${anim}`);
  }

  public async loadCharacterAnimClip(file: File, slot?: CharacterAnimState): Promise<string> {
    this.audio.unlock();
    const res = await loadCustomAnimationClipGLB(this.playerRig, file, slot);
    void saveStoredFile(`anim:${res.slot}`, file);
    this.showToast(`Saved ${file.name} -> ${res.slot.toUpperCase()} (${res.matchedTracks} tracks)`);
    this.emitHUD();
    return `${res.slot.toUpperCase()} (${res.matchedTracks} tracks)`;
  }

  public async loadCharacterAnimClipsBulk(files: File[]): Promise<string> {
    this.audio.unlock();
    const mapped: string[] = [];
    for (const f of files) {
      try {
        const res = await loadCustomAnimationClipGLB(this.playerRig, f);
        void saveStoredFile(`anim:${res.slot}`, f);
        mapped.push(res.slot);
      } catch (err) {
        this.showToast(`Skipped ${f.name}: ${err instanceof Error ? err.message : 'mismatch'}`);
      }
    }
    this.emitHUD();
    if (mapped.length === 0) throw new Error('No animation clips matched the active character skeleton.');
    this.showToast(`Saved ${mapped.length} Mixamo clips: ${mapped.join(', ')}`);
    return `${mapped.length} clips mapped (${mapped.join(', ')})`;
  }

  public clearCharacterAnimClip(slot: CharacterAnimState): void {
    clearCustomAnimationClip(this.playerRig, slot);
    void deleteStoredFile(`anim:${slot}`);
    this.showToast(`Cleared clip for ${slot} (using auto pose)`);
    this.emitHUD();
  }

  public rotateCustomCharacterFacing(): void {
    const next = ((this.playerRig.facingOffsetDeg || 0) + 90) % 360;
    setCharacterFacingOffset(this.playerRig, next);
    this.showToast(`Character Facing Offset: ${next}°`);
    this.emitHUD();
  }

  // === Player Actions (triggered by Photo 1/2 controls or Keyboard) ===

  public toggleCameraMode(): void {
    this.audio.playClick();
    this.settings.cameraMode = this.settings.cameraMode === 'tpp' ? 'fpp' : 'tpp';
    this.showToast(this.settings.cameraMode === 'fpp' ? 'First-Person (FPP)' : 'Third-Person (TPP)');
    this.emitHUD();
  }

  public toggleCrouch(): void {
    if (this.activeVehicle) return;
    this.audio.playClick();
    this.crouching = !this.crouching;
    if (this.crouching) this.prone = false;
  }

  public toggleProne(): void {
    if (this.activeVehicle) return;
    this.audio.playClick();
    this.prone = !this.prone;
    if (this.prone) this.crouching = false;
  }

  public toggleCarry(): void {
    if (this.activeVehicle) return;
    this.audio.playClick();
    this.carrying = !this.carrying;
    this.showToast(this.carrying ? 'Rescue / Carry Stance' : 'Carry Released');
  }

  public jumpOrExitParachute(): void {
    this.audio.unlock();
    if (this.activeVehicle) {
      this.activeVehicle.speed *= 0.88;
      return;
    }
    if (this.parachuting) {
      this.parachuting = false;
      this.showToast('Parachute Cut');
      return;
    }
    if (!this.airborne) {
      this.pvy = 8.4;
      this.airborne = true;
      this.crouching = false;
      this.prone = false;
      this.audio.playFootstep(true);
    }
  }

  public deployParachute(): void {
    this.audio.unlock();
    if (this.activeVehicle) return;
    if (!this.airborne) {
      // Sky-drop jump boost above Ghanta Ghar skyline!
      this.py = Math.max(this.py, 26);
      this.pvy = -1.5;
      this.airborne = true;
      this.parachuting = true;
      this.showToast('Parachute Deployed · Glide over Saharanpur!');
      this.audio.playChime(false);
    } else {
      this.parachuting = !this.parachuting;
    }
  }

  public useMedkit(): void {
    this.audio.unlock();
    if (this.medkits <= 0 || this.hp >= this.maxHp) {
      this.showToast(this.medkits <= 0 ? 'No Medkits — Buy at Shop' : 'Health Full');
      return;
    }
    this.medkits--;
    this.hp = Math.min(this.maxHp, this.hp + 55);
    this.healTimer = 1.2;
    this.healFlash = 0.8;
    this.audio.playChime(false);
    this.showToast('+55 HP Healed');
  }

  public throwGrenade(): void {
    this.audio.unlock();
    if (this.grenades <= 0 || this.activeVehicle) {
      this.showToast(this.grenades <= 0 ? 'No Grenades — Buy at Shop' : 'Exit car to throw');
      return;
    }
    this.grenades--;
    this.throwTimer = 0.55;
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 14, 12),
      new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 0.45, metalness: 0.5 }),
    );
    const fx = Math.sin(this.pYaw);
    const fz = Math.cos(this.pYaw);
    mesh.position.set(this.px + fx * 0.6, this.py + 1.45, this.pz + fz * 0.6);
    this.scene.add(mesh);
    this.grenadesLive.push({
      mesh,
      x: mesh.position.x,
      y: mesh.position.y,
      z: mesh.position.z,
      vx: fx * 15.5,
      vy: 7.5,
      vz: fz * 15.5,
      fuse: 1.8,
    });
    this.audio.playFootstep(true);
    this.showToast('Grenade Out!');
  }

  public reload(): void {
    this.audio.unlock();
    if (this.reloadTimer > 0 || this.ammo >= this.magSize || this.reserveAmmo <= 0) return;
    this.reloadTimer = 1.15;
    this.audio.playReload();
  }

  public cancelAction(): void {
    this.reloadTimer = 0;
    this.touchInput.aiming = false;
    this.keyAiming = false;
    this.crouching = false;
    this.prone = false;
    this.carrying = false;
    this.previewAnim = null;
    this.audio.playClick();
  }

  public triggerHornPulse(): void {
    this.audio.unlock();
    this.audio.playTestHorn();
    this.showToast('HONK! UP-11 Style');
  }

  public triggerVoiceEmote(): void {
    this.audio.unlock();
    this.audio.playChime(false);
    this.showToast('Saharanpur Radio: "Kya haal hai bhai!"');
  }

  public openNearDoor(): void {
    const v = this.findNearestVehicle(6.5);
    if (v) {
      v.rig.doorOpenAngle = v.rig.doorOpenAngle > 0.3 ? 0 : 1.05;
      this.audio.playDoor();
      this.showToast(v.rig.doorOpenAngle > 0.3 ? 'Door Opened' : 'Door Closed');
    } else {
      this.showToast('Move closer to a vehicle door');
    }
  }

  public enterNearestVehicle(): void {
    this.audio.unlock();
    if (this.activeVehicle) {
      this.exitVehicle();
      return;
    }
    const v = this.findNearestVehicle(6.8);
    if (!v) {
      this.showToast('No vehicle nearby');
      return;
    }
    v.isAI = false;
    v.rig.doorOpenAngle = 1.05;
    this.activeVehicle = v;
    // Keep rider/driver visible inside cars & directly on bikes/autos!
    this.playerRig.root.visible = true;
    this.crouching = false;
    this.prone = false;
    this.parachuting = false;
    this.camYaw = v.yaw + Math.PI;
    this.audio.playDoor();
    if (v.isPolice) {
      this.raiseWanted(1);
    }
    this.showToast(`Driving ${v.rig.info.name}`);
    this.emitHUD();
  }

  public exitVehicle(): void {
    if (!this.activeVehicle) return;
    const v = this.activeVehicle;
    v.rig.doorOpenAngle = 1.0;
    const sideX = Math.cos(v.yaw) * 2.15;
    const sideZ = -Math.sin(v.yaw) * 2.15;
    this.px = v.x + sideX;
    this.pz = v.z + sideZ;
    this.py = this.getActiveGroundHeight(this.px, this.pz);
    this.pYaw = v.yaw;
    this.activeVehicle = null;
    this.playerRig.root.visible = true;
    this.playerRig.root.rotation.set(0, this.pYaw, 0);
    this.playerRig.root.scale.setScalar(1);
    this.audio.playDoor();
    this.emitHUD();
  }

  public buyShopItem(id: string, price: number, vehicleKind?: VehicleKind): boolean {
    this.audio.unlock();
    if (this.cash < price) {
      this.showToast('Insufficient Cash (₹)');
      return false;
    }
    this.cash -= price;
    this.profile = { ...this.profile, cash: this.cash };
    saveProfile(this.profile);
    this.audio.playChime(true);

    if (id === 'medkit') {
      this.medkits += 2;
      this.showToast('Bought 2x Medkits');
    } else if (id === 'grenade') {
      this.grenades += 3;
      this.showToast('Bought 3x Grenades');
    } else if (id === 'armor') {
      this.armor = 100;
      this.hp = this.maxHp;
      this.showToast('Full Armor & HP Equipped');
    } else if (id === 'ammo') {
      this.reserveAmmo += 120;
      this.ammo = this.magSize;
      this.showToast('+120 Ammo Refilled');
    } else if (vehicleKind) {
      const spawnX = this.px + Math.sin(this.pYaw) * 5.2;
      const spawnZ = this.pz + Math.cos(this.pYaw) * 5.2;
      const veh = this.spawnVehicle(vehicleKind, spawnX, spawnZ, this.pYaw, { isPlayerOwned: true });
      if (this.customCarTemplateFile && vehicleKind === 'suv') {
        loadCustomVehicleGLB(this.customCarTemplateFile, this.textures).then((rig) => {
          this.scene.remove(veh.rig.root);
          rig.root.position.set(veh.x, veh.y, veh.z);
          rig.root.rotation.y = veh.yaw;
          veh.rig = rig;
          this.scene.add(rig.root);
        });
      }
      this.showToast(`Delivered ${veh.rig.info.name}!`);
    }
    this.emitHUD();
    return true;
  }

  private findNearestVehicle(maxDist: number): VehicleEntity | null {
    let best: VehicleEntity | null = null;
    let bestD = maxDist;
    for (const v of this.vehicles) {
      const d = Math.hypot(v.x - this.px, v.z - this.pz);
      if (d < bestD) {
        best = v;
        bestD = d;
      }
    }
    return best;
  }

  private raiseWanted(amount: number): void {
    this.wantedLevel = Math.min(5, this.wantedLevel + amount);
    this.wantedCooldown = 28;
  }

  private showToast(msg: string): void {
    this.toastMsg = msg;
    this.toastTimer = 2.6;
  }

  // === Particles / Explosions / Shooting ===
  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    color: number,
    size: number,
    life: number,
    grow = 1.0,
  ): void {
    if (this.particles.length > 140) {
      const old = this.particles.shift()!;
      this.scene.remove(old.mesh);
      (old.mesh.geometry as THREE.BufferGeometry).dispose();
      (old.mesh.material as THREE.Material).dispose();
    }
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(size, 6, 6),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 }),
    );
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
    this.particles.push({ mesh, vx, vy, vz, life, maxLife: life, grow });
  }

  private triggerExplosion(x: number, y: number, z: number): void {
    this.audio.playExplosion();
    this.screenShake = Math.max(this.screenShake, 0.9);
    this.hitstopTimer = 0.045;
    this.raiseWanted(1);

    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 2 + Math.random() * 11;
      const col = i % 3 === 0 ? 0xfde047 : i % 3 === 1 ? 0xf97316 : 0x334155;
      this.spawnParticle(
        x,
        y + 0.5,
        z,
        Math.cos(a) * sp,
        3 + Math.random() * 9,
        Math.sin(a) * sp,
        col,
        0.35 + Math.random() * 0.5,
        0.5 + Math.random() * 0.55,
        2.2,
      );
    }

    // Flee NPCs & knock vehicles
    for (const npc of this.npcs) {
      const d = Math.hypot(npc.x - x, npc.z - z);
      if (d < 28) npc.fleeTimer = 8;
    }
    for (const v of this.vehicles) {
      const d = Math.hypot(v.x - x, v.z - z);
      if (d < 12) {
        v.vy = 4.5 * (1 - d / 12);
        v.hp = Math.max(15, v.hp - 40);
      }
    }
  }

  private fireBullet(): void {
    if (this.reloadTimer > 0) return;
    if (this.ammo <= 0) {
      this.reload();
      return;
    }
    this.ammo--;
    this.fireCooldown = 0.135;
    this.fireRecoil = 1.0;
    this.muzzleTimer = 0.06;
    this.screenShake = Math.max(this.screenShake, 0.14);
    this.audio.playGunshot();

    const originY = this.py + (this.crouching ? 1.05 : this.prone ? 0.45 : 1.48);
    const dirX = -Math.sin(this.camYaw) * Math.cos(this.camPitch);
    const dirY = -Math.sin(this.camPitch);
    const dirZ = -Math.cos(this.camYaw) * Math.cos(this.camPitch);

    const endX = this.px + dirX * 55;
    const endY = Math.max(0.1, originY + dirY * 55);
    const endZ = this.pz + dirZ * 55;

    const pts = [new THREE.Vector3(this.px, originY, this.pz), new THREE.Vector3(endX, endY, endZ)];
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9 }),
    );
    this.scene.add(line);
    this.tracers.push({ line, life: 0.08 });

    // Impact sparks
    this.spawnParticle(endX, endY, endZ, (Math.random() - 0.5) * 4, 3, (Math.random() - 0.5) * 4, 0xfbbf24, 0.14, 0.25, 0.5);

    // Scare nearby NPCs & raise wanted if firing near people
    let scaredAny = false;
    for (const npc of this.npcs) {
      const d = Math.hypot(npc.x - this.px, npc.z - this.pz);
      if (d < 30) {
        npc.fleeTimer = 7;
        scaredAny = true;
      }
    }
    if (scaredAny && this.wantedLevel < 2) {
      this.raiseWanted(1);
    }
  }

  // === Collision helper ===
  private resolveWorldCollision(x: number, z: number, radius: number): { x: number; z: number; hit: boolean } {
    const bound = this.activeMapSlot !== 0 && this.customMapInstance ? this.customMapInstance.radiusM : WORLD_HALF_SIZE;
    let nx = Math.max(-bound, Math.min(bound, x));
    let nz = Math.max(-bound, Math.min(bound, z));
    let hit = nx !== x || nz !== z;

    const useCustom = this.activeMapSlot !== 0 && this.customMapInstance;
    if (!useCustom) {
      for (const c of this.world.circleColliders) {
        const dx = nx - c.x;
        const dz = nz - c.z;
        const dist = Math.hypot(dx, dz);
        const minD = c.r + radius;
        if (dist < minD && dist > 0.001) {
          const push = (minD - dist) / dist;
          nx += dx * push;
          nz += dz * push;
          hit = true;
        }
      }
    }

    const activeBoxes = useCustom ? this.customMapInstance!.colliders : this.world.boxColliders;
    for (const b of activeBoxes) {
      const cx = Math.max(b.minX, Math.min(nx, b.maxX));
      const cz = Math.max(b.minZ, Math.min(nz, b.maxZ));
      const dx = nx - cx;
      const dz = nz - cz;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        hit = true;
        if (distSq > 0.0001) {
          const dist = Math.sqrt(distSq);
          nx += (dx / dist) * (radius - dist);
          nz += (dz / dist) * (radius - dist);
        } else {
          // Push out nearest face
          const dL = Math.abs(nx - b.minX);
          const dR = Math.abs(b.maxX - nx);
          const dT = Math.abs(nz - b.minZ);
          const dB = Math.abs(b.maxZ - nz);
          const m = Math.min(dL, dR, dT, dB);
          if (m === dL) nx = b.minX - radius;
          else if (m === dR) nx = b.maxX + radius;
          else if (m === dT) nz = b.minZ - radius;
          else nz = b.maxZ + radius;
        }
      }
    }

    return { x: nx, z: nz, hit };
  }

  // === Core Loop ===
  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.fpsSamples = THREE.MathUtils.lerp(this.fpsSamples, 1 / Math.max(0.008, rawDt), 0.1);

    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
    } else if (this.phase === 'playing') {
      this.elapsed += dt;
      this.updateSimulation(dt);
    } else if (this.phase === 'title') {
      this.elapsed += dt;
      this.world.update(dt, this.elapsed, this.settings.timeOfDay, this.px, this.pz);
      updateCharacterAnimation(this.playerRig, 'idle', dt, 0, 0, 0, 0, false);
      this.updateTitleCamera();
    }

    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private updateTitleCamera(): void {
    // FF-Style Ghanta Ghar Golden Sunset Turntable Lobby Camera (draggable orbit!)
    if (!this.draggingCamera) {
      this.lobbyOrbitYaw += 0.00055;
    }
    const sel = this.profile.selectedVehicleKind;
    const dist = sel === 'bus' ? 11.4 : sel === 'bike' ? 6.6 : 7.6;
    const targetX = sel === 'bus' ? 1.55 : 0.7;
    const targetZ = 23.4;
    const sway = Math.sin(this.elapsed * 0.45) * 0.16;
    const cx = targetX + Math.sin(this.lobbyOrbitYaw) * dist;
    const cz = targetZ + Math.cos(this.lobbyOrbitYaw) * dist;
    const cy = sel === 'bus' ? 3.2 + sway : 2.15 + sway;
    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(targetX, sel === 'bus' ? 1.85 : 1.35, targetZ - 0.6);
  }

  private updateSimulation(dt: number): void {
    const isNight = this.settings.timeOfDay === 'night';
    this.world.update(dt, this.elapsed, this.settings.timeOfDay, this.px, this.pz);
    // Monsoon thunder & subtle sky lightning flash
    if (this.settings.timeOfDay === 'monsoon') {
      this.thunderTimer -= dt;
      if (this.thunderTimer <= 0) {
        this.thunderTimer = 8 + Math.random() * 11;
        this.audio.playThunder();
        this.sunLight.intensity = 3.2;
      } else if (this.sunLight.intensity > 0.86) {
        this.sunLight.intensity = Math.max(0.85, this.sunLight.intensity - dt * 5.2);
      }
    }

    // Dynamic texel-snapped shadow-following key light centered around player
    const snapX = Math.round(this.px / 2) * 2;
    const snapZ = Math.round(this.pz / 2) * 2;
    this.sunLight.target.position.set(snapX, 0, snapZ);
    this.sunLight.position.set(snapX + this.sunOffset.x, this.sunOffset.y, snapZ + this.sunOffset.z);

    // Apply touch look deltas
    if (this.touchInput.lookDeltaX !== 0 || this.touchInput.lookDeltaY !== 0) {
      const sens = 0.0052 * this.settings.layout.cameraSensitivity;
      this.camYaw -= this.touchInput.lookDeltaX * sens;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + this.touchInput.lookDeltaY * sens, -0.55, 0.85);
      this.touchInput.lookDeltaX = 0;
      this.touchInput.lookDeltaY = 0;
    }

    // Decaying timers
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastMsg = null;
    }
    if (this.hitFlash > 0) this.hitFlash = Math.max(0, this.hitFlash - dt * 2.5);
    if (this.healFlash > 0) this.healFlash = Math.max(0, this.healFlash - dt * 1.8);
    if (this.screenShake > 0) this.screenShake = Math.max(0, this.screenShake - dt * 2.6);
    if (this.fireRecoil > 0) this.fireRecoil = Math.max(0, this.fireRecoil - dt * 6);
    if (this.fireCooldown > 0) this.fireCooldown -= dt;
    if (this.muzzleTimer > 0) this.muzzleTimer -= dt;
    if (this.healTimer > 0) this.healTimer -= dt;
    if (this.throwTimer > 0) this.throwTimer -= dt;
    if (this.previewAnimTimer > 0) {
      this.previewAnimTimer -= dt;
      if (this.previewAnimTimer <= 0) this.previewAnim = null;
    }
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        const need = this.magSize - this.ammo;
        const take = Math.min(need, this.reserveAmmo);
        this.ammo += take;
        this.reserveAmmo -= take;
      }
    }
    if (this.wantedLevel > 0) {
      this.wantedCooldown -= dt;
      if (this.wantedCooldown <= 0) {
        this.wantedLevel = Math.max(0, this.wantedLevel - 1);
        this.wantedCooldown = 25;
      }
    }

    const kbMoveX = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const kbMoveY = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const kbSprint = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const kbHorn = this.keys.has('KeyX');

    const hornActive = kbHorn || this.touchInput.horn;

    // Update Active Player (On-Foot OR Driving)
    if (this.activeVehicle) {
      this.updatePlayerDriving(dt, kbMoveX, kbMoveY, hornActive);
    } else {
      this.updatePlayerOnFoot(dt, kbMoveX, kbMoveY, kbSprint);
    }

    // Update AI Vehicles & Police Chase
    let nearestPoliceDist = 999;
    this.sirenTimer += dt;
    const sirenRedOn = Math.floor(this.sirenTimer * 6) % 2 === 0;
    for (const v of this.vehicles) {
      if (v === this.activeVehicle) continue;
      this.updateVehicleAI(v, dt);
      if (v.isPolice) {
        const d = Math.hypot(v.x - this.px, v.z - this.pz);
        if (d < nearestPoliceDist) nearestPoliceDist = d;
        const flashOn = this.wantedLevel > 0 || isNight;
        if (v.rig.sirenLightRed) v.rig.sirenLightRed.intensity = flashOn && sirenRedOn ? 6 : 0;
        if (v.rig.sirenLightBlue) v.rig.sirenLightBlue.intensity = flashOn && !sirenRedOn ? 6 : 0;
      }
      // Door close lerp
      v.rig.doorOpenAngle = THREE.MathUtils.lerp(v.rig.doorOpenAngle, 0, 1 - Math.exp(-5 * dt));
      if (v.rig.driverDoor) v.rig.driverDoor.rotation.y = v.rig.doorOpenAngle;
    }

    // Update NPCs
    this.updateNPCs(dt);

    // Update Particles / Grenades / Tracers & Scattered Gun Pickups
    this.updateEffects(dt);
    this.updateWeaponPickups(dt);

    // Update Mission Check (Duplicate-Reward Proof + Saved Progress!)
    this.missionBeacon.rotation.y += dt * 1.4;
    const m = this.world.missionPositions[this.currentMissionIdx % this.world.missionPositions.length];
    if (m && Math.hypot(this.px - m.x, this.pz - m.z) < 10.5) {
      if (!this.completedMissionIds.has(m.id)) {
        this.completedMissionIds.add(m.id);
        this.completedMissions = this.completedMissionIds.size;
        this.cash += m.reward;
        this.profile = {
          ...this.profile,
          cash: this.cash,
          completedMissionIds: Array.from(this.completedMissionIds),
        };
        saveProfile(this.profile);
        this.awardXp(250);
        this.audio.playChime(true);
        this.showToast(`Mission Complete! +₹${m.reward.toLocaleString()} · +250 XP`);
      } else {
        this.showToast(`Visited ${m.district} (Already completed)`);
      }
      // Advance to next uncompleted mission if available
      const total = this.world.missionPositions.length;
      let nextIdx = (this.currentMissionIdx + 1) % total;
      for (let i = 0; i < total; i++) {
        const cand = (this.currentMissionIdx + 1 + i) % total;
        if (!this.completedMissionIds.has(this.world.missionPositions[cand].id)) {
          nextIdx = cand;
          break;
        }
      }
      this.currentMissionIdx = nextIdx;
      this.positionMissionBeacon();
      this.gpsRecalcTimer = 0;
    }

    // Periodically recompute live Dijkstra GPS route to active mission
    this.gpsRecalcTimer -= dt;
    if (m && this.gpsRecalcTimer <= 0) {
      this.gpsRecalcTimer = 0.45;
      this.lastGpsRoute = computeGPSRoute(this.world.roadGraph, this.px, this.pz, m.x, m.z);
    }

    // Update Camera
    this.updateCamera(dt);

    // Continuous Audio (with vehicle-specific exhaust: Bullet thump, Supercar V10, Auto putt-putt, Bus diesel!)
    const speedNorm = this.activeVehicle ? Math.min(1, Math.abs(this.activeVehicle.speed) / 36) : 0;
    const gas = this.activeVehicle ? Math.max(kbMoveY > 0 ? 1 : 0, this.touchInput.gas) : 0;
    const slip = this.activeVehicle ? this.activeVehicle.slipRatio : 0;
    this.audio.updateContinuous(
      dt,
      !!this.activeVehicle,
      speedNorm,
      gas,
      hornActive,
      this.wantedLevel > 0,
      nearestPoliceDist,
      slip,
      this.activeVehicle?.rig.kind,
    );

    // Draw Minimap directly (zero React re-renders!)
    this.renderMinimap();

    // Throttled HUD snapshot push (~12Hz)
    this.hudTimer += dt;
    if (this.hudTimer >= 0.08) {
      this.hudTimer = 0;
      this.emitHUD();
    }
  }

  private updatePlayerOnFoot(dt: number, kbX: number, kbY: number, kbSprint: boolean): void {
    const moveX = THREE.MathUtils.clamp(kbX + this.touchInput.moveX, -1, 1);
    const moveY = THREE.MathUtils.clamp(kbY + this.touchInput.moveY, -1, 1);
    const mag = Math.min(1, Math.hypot(moveX, moveY));
    const aiming = this.keyAiming || this.touchInput.aiming;
    const firing = this.keyFiring || this.touchInput.firing;
    const sprinting = (kbSprint || this.touchInput.sprint) && mag > 0.25 && !aiming && !this.crouching && !this.prone;

    const maxSpeed = this.parachuting ? 11.5 : this.prone ? 2.1 : this.crouching ? 3.8 : sprinting ? 9.8 : aiming ? 3.5 : 5.8;

    if (mag > 0.05) {
      // Camera-relative movement direction
      const fwdX = -Math.sin(this.camYaw);
      const fwdZ = -Math.cos(this.camYaw);
      const rightX = Math.cos(this.camYaw);
      const rightZ = -Math.sin(this.camYaw);
      const vx = (fwdX * moveY + rightX * moveX) * maxSpeed;
      const vz = (fwdZ * moveY + rightZ * moveX) * maxSpeed;
      const col = this.resolveWorldCollision(this.px + vx * dt, this.pz + vz * dt, 0.45);
      this.px = col.x;
      this.pz = col.z;

      if (!aiming && !firing) {
        const targetYaw = Math.atan2(vx, vz);
        let diff = targetYaw - this.pYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.pYaw += diff * (1 - Math.exp(-12 * dt));
      }

      if (!this.airborne) {
        this.footstepTimer -= dt;
        if (this.footstepTimer <= 0) {
          this.footstepTimer = sprinting ? 0.28 : 0.42;
          this.audio.playFootstep(sprinting);
        }
      }
    }

    if (aiming || firing) {
      const targetYaw = this.camYaw + Math.PI;
      let diff = targetYaw - this.pYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.pYaw += diff * (1 - Math.exp(-18 * dt));
    }

    if (firing && this.fireCooldown <= 0) {
      this.fireBullet();
    }

    // Gravity / Ground / Parachute glide
    const groundY = this.getActiveGroundHeight(this.px, this.pz);
    const grav = this.parachuting ? -2.8 : -22;
    this.pvy += grav * dt;
    if (this.parachuting && this.pvy < -3.4) this.pvy = -3.4;
    this.py += this.pvy * dt;
    if (this.py <= groundY) {
      this.py = groundY;
      this.pvy = 0;
      this.airborne = false;
      this.parachuting = false;
    } else {
      this.airborne = true;
    }

    // Determine Animation State
    let animState: CharacterAnimState = 'idle';
    if (this.previewAnim) animState = this.previewAnim;
    else if (this.parachuting) animState = 'parachute';
    else if (this.airborne) animState = 'jump';
    else if (this.healTimer > 0) animState = 'heal';
    else if (this.throwTimer > 0) animState = 'throw';
    else if (this.reloadTimer > 0) animState = 'reload';
    else if (firing) animState = 'fire';
    else if (aiming) animState = 'aim';
    else if (this.carrying) animState = 'carry';
    else if (this.prone) animState = 'prone';
    else if (this.crouching) animState = 'crouch';
    else if (sprinting) animState = 'sprint';
    else if (mag > 0.55) animState = 'run';
    else if (mag > 0.08) animState = 'walk';

    this.playerRig.root.position.set(this.px, this.py, this.pz);
    this.playerRig.root.rotation.y = this.pYaw;
    if (this.playerRig.muzzleFlash) {
      this.playerRig.muzzleFlash.visible = this.muzzleTimer > 0;
      this.playerRig.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
    }
    if (this.equippedWeaponClone) {
      this.equippedWeaponClone.visible = true;
    }
    updateCharacterAnimation(
      this.playerRig,
      animState,
      dt,
      mag,
      this.camPitch,
      this.fireRecoil,
      1 - Math.max(0, this.reloadTimer / 1.15),
      aiming || firing || this.reloadTimer > 0,
    );
  }

  private updatePlayerDriving(dt: number, kbX: number, kbY: number, hornActive: boolean): void {
    const v = this.activeVehicle!;
    const sens = this.settings.layout.steeringSensitivity;

    const gas = Math.max(kbY > 0 ? 1 : 0, this.touchInput.gas);
    const brake = Math.max(kbY < 0 ? 1 : 0, this.touchInput.brake);
    const handbrake = this.keys.has('Space');

    const vKind = v.rig.kind;
    const isBike = vKind === 'bike';
    const isBus = vKind === 'bus';
    const maxSpeed = isBike ? 48 : vKind === 'sports' ? 44 : vKind === 'police' ? 37 : isBus ? 26 : vKind === 'auto' ? 24 : 33;
    const baseAccel = isBike ? 30 : vKind === 'sports' ? 28 : isBus ? 13 : vKind === 'auto' ? 16 : 21;

    // Real 540-degree multi-turn steering wheel (-270°..+270°) with speed-dependent caster return torque
    const absSpd = Math.abs(v.speed);
    if (Math.abs(this.touchInput.steer) > 0.01) {
      // Touch wheel directly maps -1..1 across full 540° lock-to-lock
      v.steeringWheelDeg = THREE.MathUtils.clamp(this.touchInput.steer * 270, -270, 270);
    } else if (Math.abs(kbX) > 0.01) {
      const turnRate = (380 * sens) / (1 + absSpd * 0.012);
      v.steeringWheelDeg = THREE.MathUtils.clamp(v.steeringWheelDeg + kbX * turnRate * dt, -270, 270);
    } else if (this.settings.layout.steeringAutoCenter) {
      // Caster self-aligning return strengthens smoothly with vehicle speed
      const casterReturn = 2.6 + Math.min(7.5, absSpd * 0.28);
      v.steeringWheelDeg = THREE.MathUtils.lerp(v.steeringWheelDeg, 0, 1 - Math.exp(-casterReturn * dt));
      if (Math.abs(v.steeringWheelDeg) < 0.25) v.steeringWheelDeg = 0;
    }

    // Steering wheel angle -> road wheel angle (max ±33° / 0.58 rad, sensitive ratio)
    const wheelNorm = v.steeringWheelDeg / 270; // -1..+1 (positive = right turn)
    const speedLimitFactor = 1 / (1 + absSpd * 0.016);
    v.steerAngle = -wheelNorm * 0.58 * Math.min(1.2, sens) * (0.45 + 0.55 * speedLimitFactor);

    // Basis vectors for local chassis frame (+Z forward, +X left in right-hand +Y up)
    const sinY = Math.sin(v.yaw);
    const cosY = Math.cos(v.yaw);
    const fwdX = sinY;
    const fwdZ = cosY;
    const rightX = cosY;
    const rightZ = -sinY;

    // Decompose world velocity into forward & lateral components for real tire grip / drift
    let vFwd = v.velX * fwdX + v.velZ * fwdZ;
    let vLat = v.velX * rightX + v.velZ * rightZ;

    // Torque-curve acceleration / braking / reverse
    const gearRatioFactor = 1.0 - Math.min(0.45, Math.abs(vFwd) / (maxSpeed * 1.35));
    if (gas > 0.05) {
      vFwd += baseAccel * gearRatioFactor * gas * dt;
    }
    if (brake > 0.05 || handbrake) {
      const bForce = handbrake ? 38 : 34;
      if (vFwd > 0.8) {
        vFwd = Math.max(0, vFwd - bForce * Math.max(brake, handbrake ? 1 : 0) * dt);
      } else if (!handbrake) {
        vFwd -= 13.5 * brake * dt; // Reverse
      }
    }
    // Aerodynamic + rolling drag
    const drag = gas > 0.05 ? 0.32 : 1.35;
    vFwd *= Math.exp(-drag * dt);
    vFwd = THREE.MathUtils.clamp(vFwd, -12, maxSpeed);

    // Ackermann-style angular yaw rate scaled by speed
    const wheelBase = Math.max(2.1, v.rig.length * 0.62);
    const turningScale = Math.min(1, Math.abs(vFwd) / 3.8);
    const dirSign = vFwd >= -0.05 ? 1 : -1;
    const ackermannYawRate = (Math.tan(v.steerAngle) / wheelBase) * vFwd * (handbrake ? 1.55 : 1.15);
    v.yaw += THREE.MathUtils.clamp(ackermannYawRate, -2.9, 2.9) * turningScale * (dirSign === -1 ? 0.85 : 1) * dt;

    // Lateral tire grip (tight normally, loose tail-out drift on handbrake or hard turn at speed!)
    const isDrifting = handbrake || (Math.abs(vLat) > 2.2 && Math.abs(vFwd) > 10);
    const lateralGrip = handbrake ? 2.4 : isDrifting ? 4.8 : 9.2;
    vLat *= Math.exp(-lateralGrip * dt);

    // Recompose world velocity along updated heading
    const nSin = Math.sin(v.yaw);
    const nCos = Math.cos(v.yaw);
    v.velX = nSin * vFwd + nCos * vLat;
    v.velZ = nCos * vFwd - nSin * vLat;
    v.speed = vFwd;

    // Calculate tire slip ratio (drives screech audio & tire smoke!)
    v.slipRatio = THREE.MathUtils.clamp(
      (Math.abs(vLat) / Math.max(4.5, absSpd)) + (handbrake && absSpd > 6 ? 0.45 : 0) + (brake > 0.6 && absSpd > 14 ? 0.3 : 0),
      0,
      1,
    );

    // Move with collision bounce
    const col = this.resolveWorldCollision(v.x + v.velX * dt, v.z + v.velZ * dt, v.rig.width * 0.55);
    if (col.hit && Math.hypot(v.velX, v.velZ) > 7) {
      this.audio.playImpact(Math.min(1, Math.hypot(v.velX, v.velZ) / 28));
      this.screenShake = Math.max(this.screenShake, 0.35);
      v.velX *= -0.25;
      v.velZ *= -0.25;
      v.speed *= -0.22;
    }
    v.x = col.x;
    v.z = col.z;

    // Ground & Stunt Ramp launching
    const groundY = this.getActiveGroundHeight(v.x, v.z);
    if (v.y <= groundY + 0.08 && groundY > 0.5 && absSpd > 14) {
      v.vy = Math.max(v.vy, absSpd * 0.42);
    }
    v.vy -= 22 * dt;
    v.y += v.vy * dt;
    if (v.y <= groundY) {
      if (v.vy < -7) {
        this.audio.playImpact(0.5);
        this.screenShake = Math.max(this.screenShake, 0.25);
        this.cash += 500;
        this.profile = { ...this.profile, stuntsLanded: this.profile.stuntsLanded + 1 };
        this.awardXp(80);
        this.showToast('Stunt Landing! +₹500 · +80 XP');
      }
      v.y = groundY;
      v.vy = 0;
    }

    // Track distance driven (km)
    this.distanceAccumM += Math.abs(vFwd) * dt;
    if (this.distanceAccumM >= 100) {
      this.profile = { ...this.profile, distanceKm: Number((this.profile.distanceKm + this.distanceAccumM / 1000).toFixed(2)) };
      this.distanceAccumM = 0;
      saveProfile(this.profile);
    }

    // Bharat Fuel Petrol Pump auto-repair / heal
    if (Math.hypot(v.x - this.world.fuelStation.x, v.z - this.world.fuelStation.z) < this.world.fuelStation.r) {
      if (v.hp < 120) {
        v.hp = 140;
        this.showToast('Bharat Fuel: Vehicle Repaired & Refueled!');
      }
    }

    // Sprung chassis suspension pitch/roll (bikes dynamically LEAN into turns!)
    const targetPitch = ((brake > 0.1 || handbrake) && vFwd > 2 ? 0.058 : 0) - gas * (isBike ? 0.075 : 0.036);
    const targetRoll = isBike
      ? THREE.MathUtils.clamp(-wheelNorm * Math.min(1, absSpd / 16) * 0.42, -0.44, 0.44)
      : isBus
      ? THREE.MathUtils.clamp((vLat * 0.008) + wheelNorm * Math.min(1, absSpd / 20) * 0.042, -0.06, 0.06)
      : THREE.MathUtils.clamp((vLat * 0.015) + wheelNorm * Math.min(1, absSpd / 18) * 0.068, -0.1, 0.1);
    v.pitch = THREE.MathUtils.lerp(v.pitch, targetPitch, 1 - Math.exp(-9 * dt));
    v.roll = THREE.MathUtils.lerp(v.roll, targetRoll, 1 - Math.exp(-9 * dt));
    v.rig.bodyTilt.rotation.x = v.pitch;
    v.rig.bodyTilt.rotation.z = v.roll;
    v.rig.doorOpenAngle = THREE.MathUtils.lerp(v.rig.doorOpenAngle, 0, 1 - Math.exp(-8 * dt));
    if (v.rig.driverDoor) v.rig.driverDoor.rotation.y = v.rig.doorOpenAngle;

    // Exact tire-circumference wheel spin (strictly around axle X!) + Ackermann front wheel steer (strictly around Y!)
    const wRad = Math.max(0.2, v.rig.wheelRadius || 0.38);
    const spinDelta = (vFwd / wRad) * dt;
    for (const w of v.rig.wheels) {
      w.rotation.x += spinDelta;
    }
    // Slight inside/outside Ackermann differential angle between front left & right wheels
    v.rig.frontWheelPivots.forEach((fp, idx) => {
      const ackBoost = isBike
        ? 1.0
        : idx === 0
        ? (v.steerAngle > 0 ? 1.12 : 0.90)
        : (v.steerAngle < 0 ? 1.12 : 0.90);
      fp.rotation.y = v.steerAngle * ackBoost;
    });
    if (v.rig.steeringWheel) {
      if (isBike) {
        v.rig.steeringWheel.rotation.y = v.steerAngle * 0.85;
      } else {
        // Interior 3D steering wheel mirrors exact 540° multi-turn angle!
        v.rig.steeringWheel.rotation.z = THREE.MathUtils.degToRad(v.steeringWheelDeg);
      }
    }

    // Brake light glow
    for (const bm of v.rig.brakeLightMeshes) {
      (bm.material as THREE.MeshStandardMaterial).emissiveIntensity = (brake > 0.05 || handbrake) ? 3.4 : 0.7;
    }

    // Volumetric tire smoke when drifting / hard braking
    if (v.slipRatio > 0.24 && absSpd > 8 && Math.random() < (0.35 + v.slipRatio * 0.45)) {
      const rearX = v.x - nSin * 1.45;
      const rearZ = v.z - nCos * 1.45;
      const side = (Math.random() > 0.5 ? 1 : -1) * (v.rig.width * 0.38);
      this.spawnParticle(
        rearX + nCos * side,
        v.y + 0.16,
        rearZ - nSin * side,
        (Math.random() - 0.5) * 1.4,
        0.75 + Math.random() * 0.5,
        (Math.random() - 0.5) * 1.4,
        0xd6d3d1,
        0.22 + v.slipRatio * 0.16,
        0.48,
        2.3,
      );
    }

    // Horn shockwave toast visual
    if (hornActive && Math.random() < 0.12) {
      for (const npc of this.npcs) {
        if (Math.hypot(npc.x - v.x, npc.z - v.z) < 16) npc.fleeTimer = 3.5;
      }
    }

    // Update vehicle transform & mount visible player cleanly on driver/rider seat!
    v.rig.root.position.set(v.x, v.y, v.z);
    v.rig.root.rotation.y = v.yaw;
    this.px = v.x;
    this.py = v.y;
    this.pz = v.z;
    this.pYaw = v.yaw;

    const seat = v.rig.seatOffset ?? (
      isBike ? { x: 0, y: 0.72, z: -0.22 }
      : vKind === 'auto' ? { x: 0, y: 0.56, z: 0.25 }
      : isBus ? { x: 0.72, y: 1.05, z: 2.35 }
      : vKind === 'sports' ? { x: 0.38, y: 0.34, z: -0.08 }
      : { x: 0.38, y: 0.62, z: -0.1 }
    );
    const sx = seat.x * nCos + seat.z * nSin;
    const sz = -seat.x * nSin + seat.z * nCos;
    const isClosedCarFpp = this.settings.cameraMode === 'fpp' && !isBike && vKind !== 'auto';
    this.playerRig.root.visible = !isClosedCarFpp;
    this.playerRig.root.position.set(v.x + sx, v.y + seat.y - 0.50, v.z + sz);
    this.playerRig.root.rotation.set(
      isBike ? v.pitch * 0.7 : 0,
      v.yaw,
      isBike ? v.roll : v.roll * 0.25,
    );
    // Slightly compact seated rider scale inside low-roof sports hypercars
    this.playerRig.root.scale.setScalar(vKind === 'sports' ? 0.88 : 1.0);
    if (this.playerRig.weapon) this.playerRig.weapon.visible = false;
    if (this.equippedWeaponClone) this.equippedWeaponClone.visible = false;
    updateCharacterAnimation(this.playerRig, 'drive', dt, 0, 0, 0, 0, false);

    // Auto-align chase camera smoothly behind vehicle when not free-looking or mouse-locked
    if (!this.touchInput.freeLook && !this.draggingCamera && !this.pointerLocked) {
      let diff = v.yaw + Math.PI - this.camYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.camYaw += diff * (1 - Math.exp(-3.4 * dt));
    }
  }

  private updateVehicleAI(v: VehicleEntity, dt: number): void {
    if (!v.isAI) {
      v.speed *= Math.exp(-4 * dt);
      v.rig.root.position.set(v.x, v.y, v.z);
      return;
    }

    let targetX: number;
    let targetZ: number;
    let targetSpeed = 10 + this.settings.trafficDensity * 6;

    if (v.isPolice && this.wantedLevel > 0) {
      targetX = this.px;
      targetZ = this.pz;
      targetSpeed = 16 + this.wantedLevel * 2.5;
    } else {
      const route = this.world.trafficRoutes[v.routeIdx % this.world.trafficRoutes.length];
      const pt = route.points[v.wpIdx % route.points.length];
      targetX = pt.x + route.laneOffset;
      targetZ = pt.z + route.laneOffset;
      if (Math.hypot(targetX - v.x, targetZ - v.z) < 8) {
        v.wpIdx = (v.wpIdx + 1) % route.points.length;
      }
    }

    const desiredYaw = Math.atan2(targetX - v.x, targetZ - v.z);
    let diff = desiredYaw - v.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    v.yaw += THREE.MathUtils.clamp(diff, -2.1 * dt, 2.1 * dt);
    v.speed = THREE.MathUtils.lerp(v.speed, targetSpeed, 1 - Math.exp(-2 * dt));

    const nx = v.x + Math.sin(v.yaw) * v.speed * dt;
    const nz = v.z + Math.cos(v.yaw) * v.speed * dt;
    const col = this.resolveWorldCollision(nx, nz, v.rig.width * 0.52);
    v.x = col.x;
    v.z = col.z;
    v.rig.root.position.set(v.x, v.y, v.z);
    v.rig.root.rotation.y = v.yaw;

    const wRad = Math.max(0.24, v.rig.wheelRadius || 0.38);
    for (const w of v.rig.wheels) w.rotation.x += (v.speed / wRad) * dt;
  }

  private updateNPCs(dt: number): void {
    for (const npc of this.npcs) {
      if (!npc.alive) continue;
      const route = this.world.sidewalkRoutes[npc.routeIdx % this.world.sidewalkRoutes.length];
      let tx = route.points[npc.wpIdx].x;
      let tz = route.points[npc.wpIdx].z;
      let spd = 1.65;

      if (npc.fleeTimer > 0) {
        npc.fleeTimer -= dt;
        tx = npc.x + (npc.x - this.px);
        tz = npc.z + (npc.z - this.pz);
        spd = 4.6;
      } else if (Math.hypot(tx - npc.x, tz - npc.z) < 2.2) {
        npc.wpIdx = (npc.wpIdx + 1) % route.points.length;
      }

      const yaw = Math.atan2(tx - npc.x, tz - npc.z);
      npc.yaw = yaw;
      const col = this.resolveWorldCollision(npc.x + Math.sin(yaw) * spd * dt, npc.z + Math.cos(yaw) * spd * dt, 0.35);
      npc.x = col.x;
      npc.z = col.z;
      npc.walkPhase += dt * spd * 3.8;

      npc.group.position.set(npc.x, 0, npc.z);
      npc.group.rotation.y = yaw;
      const swing = Math.sin(npc.walkPhase) * 0.55;
      npc.leftLeg.rotation.x = swing;
      npc.rightLeg.rotation.x = -swing;
      npc.leftArm.rotation.x = -swing * 0.8;
      npc.rightArm.rotation.x = swing * 0.8;
    }
  }

  private updateEffects(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        (p.mesh.geometry as THREE.BufferGeometry).dispose();
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= 5.5 * dt;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y = Math.max(0.05, p.mesh.position.y + p.vy * dt);
      p.mesh.position.z += p.vz * dt;
      const s = 1 + (1 - p.life / p.maxLife) * p.grow;
      p.mesh.scale.setScalar(s);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = p.life / p.maxLife;
    }

    for (let i = this.grenadesLive.length - 1; i >= 0; i--) {
      const g = this.grenadesLive[i];
      g.fuse -= dt;
      g.vy -= 18 * dt;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
      g.z += g.vz * dt;
      if (g.y < 0.14) {
        g.y = 0.14;
        g.vy *= -0.35;
        g.vx *= 0.65;
        g.vz *= 0.65;
      }
      g.mesh.position.set(g.x, g.y, g.z);
      g.mesh.rotation.x += dt * 8;
      if (g.fuse <= 0) {
        this.scene.remove(g.mesh);
        this.triggerExplosion(g.x, g.y, g.z);
        this.grenadesLive.splice(i, 1);
      }
    }

    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.scene.remove(tr.line);
        tr.line.geometry.dispose();
        (tr.line.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      }
    }
  }

  private updateCamera(dt: number): void {
    const isFPP = this.settings.cameraMode === 'fpp';
    const isAiming = this.keyAiming || this.touchInput.aiming;
    const shakeX = (Math.random() - 0.5) * this.screenShake * 0.45;
    const shakeY = (Math.random() - 0.5) * this.screenShake * 0.45;

    if (this.activeVehicle) {
      const v = this.activeVehicle;
      const spdRatio = Math.min(1, Math.abs(v.speed) / 36);
      const targetFov = isFPP ? 74 : 62 + spdRatio * 14;
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-6 * dt));
      this.camera.updateProjectionMatrix();

      if (isFPP) {
        // Cockpit Driver Eye View (right-hand drive!)
        const eyeX = v.x + Math.sin(v.yaw) * 0.25 + Math.cos(v.yaw) * 0.35;
        const eyeZ = v.z + Math.cos(v.yaw) * 0.25 - Math.sin(v.yaw) * 0.35;
        this.camera.position.set(eyeX + shakeX, v.y + v.rig.height * 0.76 + shakeY, eyeZ);
        _v2.set(
          eyeX + Math.sin(v.yaw) * 20,
          v.y + v.rig.height * 0.72,
          eyeZ + Math.cos(v.yaw) * 20,
        );
        this.camera.lookAt(_v2);
      } else {
        const dist = 7.6 + spdRatio * 2.1;
        const height = 3.15 + spdRatio * 0.5;
        _v1.set(
          v.x + Math.sin(this.camYaw) * dist,
          v.y + height,
          v.z + Math.cos(this.camYaw) * dist,
        );
        this.camera.position.lerp(_v1, 1 - Math.exp(-8 * dt));
        this.camera.position.x += shakeX;
        this.camera.position.y += shakeY;
        _v2.set(v.x, v.y + 1.55, v.z);
        this.camera.lookAt(_v2);
      }
      return;
    }

    // On-Foot Camera (TPP / Over-Shoulder ADS / FPP)
    const targetFov = isAiming ? 42 : isFPP ? 75 : 62;
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-10 * dt));
    this.camera.updateProjectionMatrix();

    const eyeH = this.prone ? 0.55 : this.crouching ? 1.15 : 1.66;
    if (isFPP) {
      this.playerRig.root.visible = false;
      this.camera.position.set(this.px + shakeX, this.py + eyeH + shakeY, this.pz);
      _v2.set(
        this.px - Math.sin(this.camYaw) * 18,
        this.py + eyeH - Math.sin(this.camPitch) * 18,
        this.pz - Math.cos(this.camYaw) * 18,
      );
      this.camera.lookAt(_v2);
    } else {
      this.playerRig.root.visible = true;
      const dist = isAiming ? 2.85 : this.parachuting ? 7.8 : 5.4;
      const shoulderOffset = isAiming ? 0.72 : 0.35;
      _v1.set(
        this.px + Math.sin(this.camYaw) * dist + Math.cos(this.camYaw) * shoulderOffset,
        this.py + eyeH + 1.05 + Math.sin(this.camPitch) * dist * 0.55,
        this.pz + Math.cos(this.camYaw) * dist - Math.sin(this.camYaw) * shoulderOffset,
      );
      this.camera.position.lerp(_v1, 1 - Math.exp(-12 * dt));
      this.camera.position.x += shakeX;
      this.camera.position.y += shakeY;

      _v3.set(
        this.px - Math.sin(this.camYaw) * (isAiming ? 12 : 2.5) + Math.cos(this.camYaw) * shoulderOffset * 0.4,
        this.py + eyeH - (isAiming ? Math.sin(this.camPitch) * 10 : -0.08),
        this.pz - Math.cos(this.camYaw) * (isAiming ? 12 : 2.5) - Math.sin(this.camYaw) * shoulderOffset * 0.4,
      );
      this.camera.lookAt(_v3);
    }
  }

  private renderMinimap(): void {
    const canvas = this.minimapCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const scale = 0.42;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(cx, cy);

    const toMapX = (wx: number) => (wx - this.px) * scale;
    const toMapY = (wz: number) => (wz - this.pz) * scale;

    // Real Verified Saharanpur Road-Graph Network (replaces fake square loops!)
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const edge of this.world.roadGraph.edges) {
      const a = this.world.roadGraph.nodes[edge.from];
      const b = this.world.roadGraph.nodes[edge.to];
      if (!a || !b) continue;
      ctx.strokeStyle =
        edge.roadType === 'highway'
          ? '#64748b'
          : edge.roadType === 'arterial'
          ? '#475569'
          : '#334155';
      ctx.lineWidth = Math.max(2.2, edge.width * scale * 0.65);
      ctx.beginPath();
      ctx.moveTo(toMapX(a.x), toMapY(a.z));
      ctx.lineTo(toMapX(b.x), toMapY(b.z));
      ctx.stroke();
    }

    // Live Dijkstra GPS Navigation Route polyline to active mission
    if (this.lastGpsRoute.points.length > 1) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(toMapX(this.lastGpsRoute.points[0].x), toMapY(this.lastGpsRoute.points[0].z));
      for (let i = 1; i < this.lastGpsRoute.points.length; i++) {
        ctx.lineTo(toMapX(this.lastGpsRoute.points[i].x), toMapY(this.lastGpsRoute.points[i].z));
      }
      ctx.stroke();
    }

    // Verified Saharanpur Landmark Dots (all 17 real locations)
    for (const lm of SAHARANPUR_LANDMARKS) {
      ctx.fillStyle = lm.color;
      ctx.beginPath();
      ctx.arc(toMapX(lm.x), toMapY(lm.z), lm.id === 'ghanta_ghar' ? 4.4 : 2.9, 0, Math.PI * 2);
      ctx.fill();
    }

    // Shops (green squares)
    ctx.fillStyle = '#22c55e';
    for (const s of this.world.shops) {
      ctx.fillRect(toMapX(s.x) - 2.8, toMapY(s.z) - 2.8, 5.6, 5.6);
    }

    // Active Mission Waypoint (gold ring)
    const m = this.world.missionPositions[this.currentMissionIdx % this.world.missionPositions.length];
    if (m) {
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(toMapX(m.x), toMapY(m.z), 6.2, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Vehicles & Police
    for (const v of this.vehicles) {
      ctx.fillStyle = v.isPolice
        ? Math.floor(this.sirenTimer * 6) % 2 === 0
          ? '#ef4444'
          : '#3b82f6'
        : v.isPlayerOwned
        ? '#f97316'
        : '#94a3b8';
      ctx.beginPath();
      ctx.arc(toMapX(v.x), toMapY(v.z), v === this.activeVehicle ? 4.5 : 2.7, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player arrow at center
    ctx.rotate(-this.camYaw);
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(0, -6.5);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  private emitHUD(): void {
    const nearVeh = !this.activeVehicle ? this.findNearestVehicle(7.2) : null;
    const nearShop = this.world.shops.some((s) => Math.hypot(s.x - this.px, s.z - this.pz) < s.r);
    const mRaw = this.world.missionPositions[this.currentMissionIdx % this.world.missionPositions.length];
    const mission: MissionInfo | null = mRaw
      ? {
          ...mRaw,
          distance: Math.round(Math.hypot(mRaw.x - this.px, mRaw.z - this.pz)),
          completed: false,
        }
      : null;

    const speedKmh = this.activeVehicle ? Math.round(Math.abs(this.activeVehicle.speed) * 3.6) : 0;
    const gear = this.activeVehicle
      ? this.activeVehicle.speed < -0.6
        ? 'R'
        : speedKmh < 3
        ? 'N'
        : String(Math.min(6, 1 + Math.floor(speedKmh / 24)))
      : 'N';

    const missionsList: MissionInfo[] = this.world.missionPositions.map((mp) => ({
      ...mp,
      distance: Math.round(Math.hypot(mp.x - this.px, mp.z - this.pz)),
      completed: this.completedMissionIds.has(mp.id),
    }));

    this.onHUD({
      phase: this.phase,
      mode: this.activeVehicle ? 'vehicle' : 'foot',
      district:
        this.activeMapSlot !== 0
          ? this.mapSlots.find((s) => s.slot === this.activeMapSlot)?.fileName || `Custom Map ${this.activeMapSlot}`
          : this.world.getDistrictAt(this.px, this.pz),
      hp: Math.round(this.hp),
      maxHp: this.maxHp,
      armor: Math.round(this.armor),
      ammo: this.ammo,
      magSize: this.magSize,
      reserveAmmo: this.reserveAmmo,
      reloading: this.reloadTimer > 0,
      medkits: this.medkits,
      grenades: this.grenades,
      cash: this.cash,
      wantedLevel: this.wantedLevel,
      speedKmh,
      gear,
      rpmRatio: Math.min(1, (speedKmh % 28) / 28 + 0.12),
      vehicleName: this.activeVehicle ? this.activeVehicle.rig.info.name : '',
      vehicleHp: this.activeVehicle ? Math.round(this.activeVehicle.hp) : 100,
      nearVehicle: !!nearVeh,
      nearVehicleName: nearVeh ? nearVeh.rig.info.name : '',
      nearShop,
      nearDoor: !!nearVeh,
      airborne: this.airborne,
      parachuting: this.parachuting,
      crouching: this.crouching,
      prone: this.prone,
      aiming: this.keyAiming || this.touchInput.aiming,
      sprinting: this.keys.has('ShiftLeft') || this.touchInput.sprint,
      carrying: this.carrying,
      animState: this.previewAnim || (this.activeVehicle ? 'drive' : 'idle'),
      cameraMode: this.settings.cameraMode,
      hornActive: this.touchInput.horn || this.keys.has('KeyX'),
      hitFlash: this.hitFlash,
      healFlash: this.healFlash,
      toast: this.toastMsg,
      mission,
      missionsList,
      completedMissions: this.completedMissions,
      totalMissions: this.world.missionPositions.length,
      characterModel: this.playerRig.info,
      carModel: this.fleetModels.car,
      fleetModels: { ...this.fleetModels },
      vehicleCategory: getVehicleCategory(this.activeVehicle ? this.activeVehicle.rig.kind : this.profile.selectedVehicleKind),
      profile: { ...this.profile },
      steeringAngleDeg: this.activeVehicle ? Math.round(-THREE.MathUtils.radToDeg(this.activeVehicle.steerAngle)) : 0,
      steeringWheelDeg: this.activeVehicle ? Math.round(this.activeVehicle.steeringWheelDeg) : 0,
      slipRatio: this.activeVehicle ? Number(this.activeVehicle.slipRatio.toFixed(2)) : 0,
      gasPressed: this.touchInput.gas > 0.05 || this.keys.has('KeyW') || this.keys.has('ArrowUp'),
      brakePressed: this.touchInput.brake > 0.05 || this.keys.has('KeyS') || this.keys.has('ArrowDown'),
      fpsHint: Math.round(this.fpsSamples),
      gpsStreet: this.lastGpsRoute.streetNames[0] || this.world.getDistrictAt(this.px, this.pz),
      gpsDistanceM: Math.round(this.lastGpsRoute.distanceM),
      weatherLabel: WEATHER_LABELS[this.settings.timeOfDay],
      activeMapSlot: this.activeMapSlot,
      mapSlots: this.mapSlots.map((s) => ({ ...s })),
      pointerLocked: this.pointerLocked,
      weaponPackName: this.weaponPackName,
      weaponSlots: this.weaponAssets.map((w) => ({ id: w.id, name: w.name, triangles: w.triangles })),
      activeWeaponIndex: this.activeWeaponIndex,
    });
  }

  // === Event Handlers ===
  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.phase === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
      this.startGame();
      return;
    }
    this.keys.add(e.code);
    if (e.code === 'Backquote' && this.phase === 'playing') {
      e.preventDefault();
      this.togglePointerLock();
      return;
    }
    if (e.code === 'Escape') {
      this.setPaused(this.phase === 'playing');
    } else if (this.phase === 'playing') {
      if (e.code === 'KeyF' || e.code === 'KeyE') this.enterNearestVehicle();
      else if (e.code === 'Space' && !this.activeVehicle) this.jumpOrExitParachute();
      else if (e.code === 'KeyC') this.toggleCrouch();
      else if (e.code === 'KeyZ') this.toggleProne();
      else if (e.code === 'KeyR') this.reload();
      else if (e.code === 'KeyG') this.throwGrenade();
      else if (e.code === 'KeyH') this.useMedkit();
      else if (e.code === 'KeyP') this.deployParachute();
      else if (e.code === 'KeyV') this.toggleCameraMode();
      else if (e.code === 'KeyB') this.onOpenShop?.();
      else if (e.code === 'KeyO') this.onOpenSettings?.();
      else if (e.code.startsWith('Digit') && this.weaponAssets.length > 0) {
        const num = Number(e.code.slice(5));
        if (num >= 1 && num <= 9 && num - 1 < this.weaponAssets.length) {
          this.selectWeaponIndex(num - 1);
        }
      }
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.keyFiring = false;
    this.keyAiming = false;
  };

  private onResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private onCanvasPointerDown = (e: PointerEvent): void => {
    if (this.phase !== 'playing' && this.phase !== 'title') return;
    this.audio.unlock();
    if (this.phase === 'playing' && e.button === 2) {
      this.keyAiming = true;
      return;
    }
    this.draggingCamera = true;
    this.lastPtrX = e.clientX;
    this.lastPtrY = e.clientY;
  };

  private onCanvasPointerMove = (e: PointerEvent): void => {
    if (this.phase === 'title') {
      if (!this.draggingCamera) return;
      const dx = e.clientX - this.lastPtrX;
      this.lastPtrX = e.clientX;
      this.lobbyOrbitYaw -= dx * 0.008;
      return;
    }
    if (this.phase !== 'playing') return;
    if (!this.draggingCamera && !this.pointerLocked) return;
    const dx = this.pointerLocked ? e.movementX : e.clientX - this.lastPtrX;
    const dy = this.pointerLocked ? e.movementY : e.clientY - this.lastPtrY;
    this.lastPtrX = e.clientX;
    this.lastPtrY = e.clientY;
    const sens = 0.0045 * this.settings.layout.cameraSensitivity;
    this.camYaw -= dx * sens;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * sens, -0.5, 0.8);
  };

  private onCanvasPointerUp = (e: PointerEvent): void => {
    if (e.button === 2) this.keyAiming = false;
    this.draggingCamera = false;
  };

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private onPointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.emitHUD();
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.phase !== 'playing' || !this.weaponAssets.length) return;
    if (e.deltaY === 0) return;
    this.selectWeaponIndex(this.activeWeaponIndex + (e.deltaY > 0 ? 1 : -1));
  };

  private bindEvents(): void {
    const el = this.renderer.domElement;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('resize', this.onResize);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    el.addEventListener('pointerdown', this.onCanvasPointerDown);
    window.addEventListener('pointermove', this.onCanvasPointerMove);
    window.addEventListener('pointerup', this.onCanvasPointerUp);
    el.addEventListener('contextmenu', this.onContextMenu);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    const el = this.renderer.domElement;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('wheel', this.onWheel);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    el.removeEventListener('pointerdown', this.onCanvasPointerDown);
    window.removeEventListener('pointermove', this.onCanvasPointerMove);
    window.removeEventListener('pointerup', this.onCanvasPointerUp);
    el.removeEventListener('contextmenu', this.onContextMenu);
    this.clearWeaponPackState();
    this.audio.dispose();
    this.customMapInstance?.dispose();
    this.world.dispose();
    this.textures.dispose();
    this.renderer.dispose();
    if (el.parentNode) el.parentNode.removeChild(el);
  }
}

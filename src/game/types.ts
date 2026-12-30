export type GamePhase = 'title' | 'playing' | 'paused' | 'wasted';

export type TimeOfDay =
  | 'morning'
  | 'afternoon'
  | 'golden'
  | 'sunset'
  | 'night'
  | 'cloudy'
  | 'fog'
  | 'rain'
  | 'heavy_rain'
  | 'monsoon'
  | 'day';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra' | 'balanced';

export type CameraMode = 'tpp' | 'fpp';

export type VehicleKind = 'suv' | 'sedan' | 'auto' | 'sports' | 'police' | 'bike' | 'bus';

export type VehicleCategory = 'car' | 'bike' | 'auto' | 'bus';

export type CustomMapSlotId = 1 | 2 | 3 | 4;

export interface MapSlotInfo {
  slot: CustomMapSlotId;
  label: string;
  fileName: string;
  isLoaded: boolean;
  triangles: number;
  groundMeshCount: number;
  colliderCount: number;
  scaleMultiplier: number;
  radiusM: number;
}

export interface PlayerProfile {
  name: string;
  level: number;
  xp: number;
  distanceKm: number;
  stuntsLanded: number;
  selectedVehicleKind: VehicleKind;
  cash?: number;
  completedMissionIds?: string[];
  activeMapSlot?: 0 | CustomMapSlotId;
  mapScaleMultipliers?: Partial<Record<CustomMapSlotId, number>>;
}

export type CharacterAnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sprint'
  | 'jump'
  | 'crouch'
  | 'prone'
  | 'aim'
  | 'fire'
  | 'reload'
  | 'heal'
  | 'throw'
  | 'carry'
  | 'parachute'
  | 'drive';

export interface ControlTransform {
  xPct: number; // 0..100 viewport width %
  yPct: number; // 0..100 viewport height %
  scale: number; // 0.5..1.6
  opacity: number; // 0.3..1.0
  visible: boolean;
}

export type OnFootControlId =
  | 'joystick'
  | 'fpp'
  | 'backpack'
  | 'medkit'
  | 'grenade'
  | 'reload'
  | 'crouch'
  | 'prone'
  | 'jump'
  | 'cancel'
  | 'aim'
  | 'fire'
  | 'carry'
  | 'parachute'
  | 'eye'
  | 'open'
  | 'shop'
  | 'getIn'
  | 'drive'
  | 'exitVehicle'
  | 'mic'
  | 'speaker'
  | 'settings';

export type DrivingControlId =
  | 'steeringWheel'
  | 'brakePedal'
  | 'gasPedal'
  | 'exitVehicle'
  | 'hornBadge'
  | 'fpp'
  | 'settings';

export interface ControlLayoutConfig {
  onFoot: Record<OnFootControlId, ControlTransform>;
  driving: Record<DrivingControlId, ControlTransform>;
  globalScale: number;
  globalOpacity: number;
  steeringSensitivity: number;
  steeringAutoCenter: boolean;
  cameraSensitivity: number;
}

export interface GameSettings {
  graphics: GraphicsQuality;
  timeOfDay: TimeOfDay;
  trafficDensity: number; // 0..1
  muted: boolean;
  masterVolume: number; // 0..1
  cameraMode: CameraMode;
  showControlsOnDesktop: boolean;
  layout: ControlLayoutConfig;
}

export type AnimClipSource = 'embedded' | 'uploaded' | 'procedural';

export interface LoadedModelInfo {
  name: string;
  isCustom: boolean;
  triangles: number;
  animations: string[];
  mappedParts: string[];
  bonesCount?: number;
  wheelCount?: number;
  isTPose?: boolean;
  facingOffsetDeg?: number;
  clipSources?: Partial<Record<CharacterAnimState, AnimClipSource>>;
}

export interface MissionInfo {
  id: string;
  title: string;
  district: string;
  reward: number;
  x: number;
  z: number;
  distance: number;
  completed: boolean;
}

export interface WeaponSlotInfo {
  id: string;
  name: string;
  triangles: number;
}

export interface HUDSnapshot {
  phase: GamePhase;
  mode: 'foot' | 'vehicle';
  district: string;
  hp: number;
  maxHp: number;
  armor: number;
  ammo: number;
  magSize: number;
  reserveAmmo: number;
  reloading: boolean;
  medkits: number;
  grenades: number;
  cash: number;
  wantedLevel: number;
  speedKmh: number;
  gear: string;
  rpmRatio: number;
  vehicleName: string;
  vehicleHp: number;
  nearVehicle: boolean;
  nearVehicleName: string;
  nearShop: boolean;
  nearDoor: boolean;
  airborne: boolean;
  parachuting: boolean;
  crouching: boolean;
  prone: boolean;
  aiming: boolean;
  sprinting: boolean;
  carrying: boolean;
  animState: CharacterAnimState;
  cameraMode: CameraMode;
  hornActive: boolean;
  hitFlash: number;
  healFlash: number;
  toast: string | null;
  mission: MissionInfo | null;
  missionsList: MissionInfo[];
  completedMissions: number;
  totalMissions: number;
  characterModel: LoadedModelInfo;
  carModel: LoadedModelInfo;
  fleetModels: Record<VehicleCategory, LoadedModelInfo>;
  vehicleCategory: VehicleCategory;
  profile: PlayerProfile;
  steeringAngleDeg: number;
  steeringWheelDeg: number;
  slipRatio: number;
  gasPressed: boolean;
  brakePressed: boolean;
  fpsHint: number;
  gpsStreet?: string;
  gpsDistanceM?: number;
  weatherLabel?: string;
  activeMapSlot?: 0 | CustomMapSlotId;
  mapSlots?: MapSlotInfo[];
  pointerLocked?: boolean;
  weaponPackName?: string;
  weaponSlots?: WeaponSlotInfo[];
  activeWeaponIndex?: number;
}

export interface InputState {
  moveX: number; // -1..1
  moveY: number; // -1..1 (positive forward)
  sprint: boolean;
  steer: number; // -1..1 (negative left, positive right)
  gas: number; // 0..1
  brake: number; // 0..1
  aiming: boolean;
  firing: boolean;
  freeLook: boolean;
  lookDeltaX: number;
  lookDeltaY: number;
  horn: boolean;
}

export interface ShopItem {
  id: string;
  name: string;
  category: 'gear' | 'vehicle';
  price: number;
  description: string;
  vehicleKind?: VehicleKind;
}

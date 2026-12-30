import type { ControlLayoutConfig, GameSettings, PlayerProfile, VehicleCategory, VehicleKind } from './types';

export const SETTINGS_STORAGE_KEY = 'saharanpur_vi_settings_v3';

export function createDefaultLayout(): ControlLayoutConfig {
  return {
    globalScale: 0.88,
    globalOpacity: 0.92,
    steeringSensitivity: 1.0,
    steeringAutoCenter: true,
    cameraSensitivity: 1.0,
    onFoot: {
      // Bottom-left glowing cyan joystick pushed cleanly to outer edge
      joystick: { xPct: 10.5, yPct: 76, scale: 0.94, opacity: 1.0, visible: true },
      // Far-left compact vertical stack with generous spacing
      backpack: { xPct: 4.5, yPct: 42, scale: 0.82, opacity: 0.92, visible: true },
      medkit: { xPct: 4.5, yPct: 55, scale: 0.82, opacity: 0.92, visible: true },
      grenade: { xPct: 4.5, yPct: 68, scale: 0.82, opacity: 0.92, visible: true },
      fpp: { xPct: 20.5, yPct: 89, scale: 0.82, opacity: 0.92, visible: true },
      // Low bottom-center contextual strip — leaves central 80%+ viewport completely open
      carry: { xPct: 31, yPct: 91, scale: 0.78, opacity: 0.9, visible: true },
      open: { xPct: 38.5, yPct: 91, scale: 0.8, opacity: 0.94, visible: true },
      shop: { xPct: 46, yPct: 91, scale: 0.8, opacity: 0.94, visible: true },
      getIn: { xPct: 53.5, yPct: 91, scale: 0.8, opacity: 0.94, visible: true },
      drive: { xPct: 61, yPct: 91, scale: 0.8, opacity: 0.94, visible: true },
      parachute: { xPct: 68.5, yPct: 91, scale: 0.78, opacity: 0.9, visible: true },
      exitVehicle: { xPct: 61, yPct: 80, scale: 0.78, opacity: 0.88, visible: false },
      // Free-look eye tucked gently to mid-right upper margin
      eye: { xPct: 79, yPct: 24, scale: 0.78, opacity: 0.88, visible: true },
      cancel: { xPct: 85.5, yPct: 24, scale: 0.78, opacity: 0.86, visible: true },
      // Right outer combat cluster with crisp spacing (NO blurred weapon card)
      aim: { xPct: 83.5, yPct: 48, scale: 0.92, opacity: 0.96, visible: true },
      jump: { xPct: 93.5, yPct: 37, scale: 0.86, opacity: 0.95, visible: true },
      fire: { xPct: 91.5, yPct: 71, scale: 0.96, opacity: 1.0, visible: true },
      reload: { xPct: 79, yPct: 73, scale: 0.84, opacity: 0.94, visible: true },
      crouch: { xPct: 81.5, yPct: 89, scale: 0.84, opacity: 0.94, visible: true },
      prone: { xPct: 91.5, yPct: 91, scale: 0.8, opacity: 0.92, visible: true },
      // Top-right small utility icons spread cleanly along top bar
      mic: { xPct: 82.5, yPct: 7, scale: 0.76, opacity: 0.88, visible: true },
      speaker: { xPct: 88.5, yPct: 7, scale: 0.76, opacity: 0.88, visible: true },
      settings: { xPct: 95, yPct: 7, scale: 0.82, opacity: 0.96, visible: true },
    },
    driving: {
      // Exact Photo 1 non-blurred controls spread neatly toward screen edges
      steeringWheel: { xPct: 14.5, yPct: 72, scale: 1.0, opacity: 0.98, visible: true },
      brakePedal: { xPct: 81.5, yPct: 75, scale: 0.94, opacity: 0.98, visible: true },
      gasPedal: { xPct: 92, yPct: 75, scale: 0.94, opacity: 0.98, visible: true },
      // Compact non-intrusive utility buttons along bottom/top edges
      exitVehicle: { xPct: 72, yPct: 88, scale: 0.84, opacity: 0.92, visible: true },
      hornBadge: { xPct: 28, yPct: 88, scale: 0.78, opacity: 0.88, visible: true },
      fpp: { xPct: 88.5, yPct: 7, scale: 0.8, opacity: 0.92, visible: true },
      settings: { xPct: 95, yPct: 7, scale: 0.82, opacity: 0.96, visible: true },
    },
  };
}

export function isTouchDevice(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
}

export function createDefaultSettings(): GameSettings {
  return {
    graphics: 'ultra',
    timeOfDay: 'golden',
    trafficDensity: 0.75,
    muted: false,
    masterVolume: 0.7,
    cameraMode: 'tpp',
    showControlsOnDesktop: isTouchDevice(),
    layout: createDefaultLayout(),
  };
}

export function loadSavedSettings(): GameSettings {
  const defaults = createDefaultSettings();
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    const mergedLayout: ControlLayoutConfig = {
      ...defaults.layout,
      ...(parsed.layout || {}),
      onFoot: {
        ...defaults.layout.onFoot,
        ...(parsed.layout?.onFoot || {}),
      },
      driving: {
        ...defaults.layout.driving,
        ...(parsed.layout?.driving || {}),
      },
    };
    const rawGfx = parsed.graphics;
    const normalizedGfx: GameSettings['graphics'] = rawGfx === 'balanced' ? 'medium' : rawGfx || defaults.graphics;
    return {
      ...defaults,
      ...parsed,
      graphics: normalizedGfx,
      layout: mergedLayout,
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: GameSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export const CONTROL_LABELS: Record<string, string> = {
  joystick: 'Joystick & Sprint',
  fpp: 'FPP / TPP Camera',
  backpack: 'Backpack / GLB',
  medkit: 'Medkit Heal',
  grenade: 'Grenade Throw',
  reload: 'Reload',
  crouch: 'Crouch',
  prone: 'Prone',
  jump: 'Jump',
  cancel: 'Cancel',
  aim: 'Aim / Scope',
  fire: 'Fire',
  carry: 'Carry / Rescue',
  parachute: 'Parachute',
  eye: 'Eye Free-Look',
  open: 'Open Door',
  shop: 'Shop',
  getIn: 'Get In Car',
  drive: 'Drive',
  exitVehicle: 'Exit Vehicle',
  mic: 'Voice Emote',
  speaker: 'Mute Audio',
  settings: 'Settings',
  steeringWheel: 'Steering Wheel',
  brakePedal: 'Brake Pedal',
  gasPedal: 'Gas Pedal',
  hornBadge: 'Horn Button',
};

export const PROFILE_STORAGE_KEY = 'saharanpur_vi_profile_v1';

export function getVehicleCategory(kind: VehicleKind): VehicleCategory {
  if (kind === 'bike') return 'bike';
  if (kind === 'auto') return 'auto';
  if (kind === 'bus') return 'bus';
  return 'car';
}

export function createDefaultProfile(): PlayerProfile {
  return {
    name: 'UP-11 Rider',
    level: 1,
    xp: 120,
    distanceKm: 0,
    stuntsLanded: 0,
    selectedVehicleKind: 'suv',
    cash: 15000,
    completedMissionIds: [],
  };
}

export function loadSavedProfile(): PlayerProfile {
  const def = createDefaultProfile();
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    return {
      ...def,
      ...parsed,
      cash: typeof parsed.cash === 'number' ? parsed.cash : def.cash,
      completedMissionIds: Array.isArray(parsed.completedMissionIds) ? parsed.completedMissionIds : [],
    };
  } catch {
    return def;
  }
}

export function saveProfile(profile: PlayerProfile): void {
  try {
    window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export const WEATHER_LABELS: Record<GameSettings['timeOfDay'], string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  day: 'Bright Noon',
  golden: 'Golden Hour',
  sunset: 'Sunset',
  night: 'City Night',
  cloudy: 'Cloudy',
  fog: 'Winter Fog',
  rain: 'Light Rain',
  heavy_rain: 'Heavy Rain',
  monsoon: 'Monsoon Storm',
};

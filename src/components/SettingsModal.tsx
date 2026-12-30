import React, { useRef, useState } from 'react';
import {
  Box,
  Car,
  Crosshair,
  Move,
  Play,
  RotateCcw,
  Sliders,
  Sun,
  Upload,
  User,
  Volume2,
  X,
} from 'lucide-react';
import type { CharacterAnimState, GameSettings, HUDSnapshot } from '../game/types';

export type SettingsTab = 'controls' | 'models' | 'world' | 'audio';

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsTab;
  settings: GameSettings;
  hud: HUDSnapshot | null;
  editMode: boolean;
  onClose: () => void;
  onUpdateSettings: (next: GameSettings) => void;
  onResetLayout: () => void;
  onToggleEditMode: () => void;
  onLoadCharacterGLB: (file: File) => Promise<string>;
  onResetCharacterGLB: () => void;
  onLoadCharacterAnimClip: (file: File, slot?: CharacterAnimState) => Promise<string>;
  onLoadCharacterAnimClipsBulk: (files: File[]) => Promise<string>;
  onClearCharacterAnimClip: (slot: CharacterAnimState) => void;
  onRotateCharacterFacing: () => void;
  onLoadCarGLB: (file: File) => Promise<string>;
  onResetCarGLB: () => void;
  onLoadWeaponPack: (file: File) => Promise<string>;
  onResetWeaponPack: () => void;
  onSelectWeapon: (index: number) => void;
  onTestAnim: (anim: CharacterAnimState) => void;
  onTestHorn: () => void;
}

const ANIM_PREVIEW_LIST: CharacterAnimState[] = [
  'idle',
  'walk',
  'run',
  'sprint',
  'jump',
  'crouch',
  'prone',
  'aim',
  'fire',
  'reload',
  'carry',
  'parachute',
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab = 'controls',
  settings,
  hud,
  editMode,
  onClose,
  onUpdateSettings,
  onResetLayout,
  onToggleEditMode,
  onLoadCharacterGLB,
  onResetCharacterGLB,
  onLoadCharacterAnimClip,
  onLoadCharacterAnimClipsBulk,
  onClearCharacterAnimClip,
  onRotateCharacterFacing,
  onLoadCarGLB,
  onResetCarGLB,
  onLoadWeaponPack,
  onResetWeaponPack,
  onSelectWeapon,
  onTestAnim,
  onTestHorn,
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [pendingSlot, setPendingSlot] = useState<CharacterAnimState | null>(null);

  const charInputRef = useRef<HTMLInputElement>(null);
  const clipBulkInputRef = useRef<HTMLInputElement>(null);
  const clipSlotInputRef = useRef<HTMLInputElement>(null);
  const carInputRef = useRef<HTMLInputElement>(null);
  const weaponPackInputRef = useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  if (!open) return null;

  const updateLayout = (patch: Partial<GameSettings['layout']>) => {
    onUpdateSettings({
      ...settings,
      layout: { ...settings.layout, ...patch },
    });
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>, target: 'char' | 'car' | 'weapons') => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setStatusMsg(
      target === 'weapons'
        ? `Splitting weapons inside ${file.name}...`
        : `Loading ${file.name}...`,
    );
    try {
      const result =
        target === 'char'
          ? await onLoadCharacterGLB(file)
          : target === 'car'
          ? await onLoadCarGLB(file)
          : await onLoadWeaponPack(file);
      setStatusMsg(`Loaded: ${result}`);
    } catch (err) {
      setStatusMsg(`Failed to load model: ${err instanceof Error ? err.message : 'Invalid file'}`);
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  };

  const handleBulkClips = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length === 0) return;
    setLoading(true);
    setStatusMsg(`Retargeting ${files.length} Mixamo animation clip(s)...`);
    try {
      const result = await onLoadCharacterAnimClipsBulk(files);
      setStatusMsg(`Loaded: ${result}`);
    } catch (err) {
      setStatusMsg(`Clip upload failed: ${err instanceof Error ? err.message : 'Invalid file'}`);
    } finally {
      setLoading(false);
      e.target.value = '';
    }
  };

  const handleSingleSlotClip = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !pendingSlot) return;
    setLoading(true);
    setStatusMsg(`Mapping ${file.name} to ${pendingSlot.toUpperCase()}...`);
    try {
      const result = await onLoadCharacterAnimClip(file, pendingSlot);
      setStatusMsg(`Mapped: ${result}`);
    } catch (err) {
      setStatusMsg(`Clip upload failed: ${err instanceof Error ? err.message : 'Mismatch'}`);
    } finally {
      setLoading(false);
      setPendingSlot(null);
      e.target.value = '';
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl bg-[#0e141f] border border-slate-700 shadow-2xl overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-[#0b1019]">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-5 h-5 text-cyan-400" />
            <h2 className="font-display text-lg font-bold tracking-wide">Game Settings &amp; Models</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg flex items-center justify-center bg-slate-800 hover:bg-slate-700 text-slate-200 transition-colors cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 px-4 py-2 border-b border-slate-800 bg-[#0b1019]">
          {(
            [
              { id: 'controls', label: 'Controls', icon: <Move className="w-3.5 h-3.5" /> },
              { id: 'models', label: 'GLB Models', icon: <Box className="w-3.5 h-3.5" /> },
              { id: 'world', label: 'World', icon: <Sun className="w-3.5 h-3.5" /> },
              { id: 'audio', label: 'Audio', icon: <Volume2 className="w-3.5 h-3.5" /> },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                tab === t.id
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 sre-scroll">
          {tab === 'controls' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg bg-[#131b29] border border-slate-800">
                <div>
                  <p className="text-sm font-semibold text-white">Drag-to-Move HUD Layout Editor</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Move steering wheel, pedals, joystick, fire &amp; buttons anywhere on screen.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onToggleEditMode();
                      if (!editMode) onClose();
                    }}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      editMode ? 'bg-amber-500 text-slate-950' : 'bg-cyan-500 text-slate-950 hover:bg-cyan-400'
                    }`}
                  >
                    {editMode ? 'Done Editing' : 'Edit Positions'}
                  </button>
                  <button
                    type="button"
                    onClick={onResetLayout}
                    className="px-3 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block space-y-2 p-3.5 rounded-lg bg-[#131b29] border border-slate-800">
                  <div className="flex justify-between text-xs font-medium">
                    <span>Controls Scale</span>
                    <span className="font-mono-num text-cyan-300">{Math.round(settings.layout.globalScale * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.65"
                    max="1.35"
                    step="0.05"
                    value={settings.layout.globalScale}
                    onChange={(e) => updateLayout({ globalScale: parseFloat(e.target.value) })}
                    className="w-full sre-slider"
                  />
                </label>

                <label className="block space-y-2 p-3.5 rounded-lg bg-[#131b29] border border-slate-800">
                  <div className="flex justify-between text-xs font-medium">
                    <span>Controls Opacity</span>
                    <span className="font-mono-num text-cyan-300">{Math.round(settings.layout.globalOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.35"
                    max="1.0"
                    step="0.05"
                    value={settings.layout.globalOpacity}
                    onChange={(e) => updateLayout({ globalOpacity: parseFloat(e.target.value) })}
                    className="w-full sre-slider"
                  />
                </label>

                <label className="block space-y-2 p-3.5 rounded-lg bg-[#131b29] border border-slate-800">
                  <div className="flex justify-between text-xs font-medium">
                    <span>Steering Sensitivity</span>
                    <span className="font-mono-num text-cyan-300">{settings.layout.steeringSensitivity.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min="0.5"
                    max="1.8"
                    step="0.05"
                    value={settings.layout.steeringSensitivity}
                    onChange={(e) => updateLayout({ steeringSensitivity: parseFloat(e.target.value) })}
                    className="w-full sre-slider"
                  />
                </label>

                <label className="block space-y-2 p-3.5 rounded-lg bg-[#131b29] border border-slate-800">
                  <div className="flex justify-between text-xs font-medium">
                    <span>Camera Look Sensitivity</span>
                    <span className="font-mono-num text-cyan-300">{settings.layout.cameraSensitivity.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min="0.4"
                    max="2.0"
                    step="0.05"
                    value={settings.layout.cameraSensitivity}
                    onChange={(e) => updateLayout({ cameraSensitivity: parseFloat(e.target.value) })}
                    className="w-full sre-slider"
                  />
                </label>
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => updateLayout({ steeringAutoCenter: !settings.layout.steeringAutoCenter })}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                    settings.layout.steeringAutoCenter
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-800 border-slate-700 text-slate-300'
                  }`}
                >
                  Steering 540° Auto-Center: {settings.layout.steeringAutoCenter ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ ...settings, showControlsOnDesktop: !settings.showControlsOnDesktop })}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                    settings.showControlsOnDesktop
                      ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300'
                      : 'bg-slate-800 border-slate-700 text-slate-300'
                  }`}
                >
                  On-Screen Touch Controls: {settings.showControlsOnDesktop ? 'VISIBLE' : 'HIDDEN'}
                </button>
              </div>
              <div className="px-3.5 py-2.5 rounded-lg bg-[#131b29] border border-slate-800 text-[11px] text-slate-300 flex flex-wrap gap-x-4 gap-y-1">
                <span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-600 text-cyan-300 font-mono-num">`</kbd> Free-Look Mouse Lock/Unlock</span>
                <span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-600 text-amber-300 font-mono-num">1–9</kbd> / Scroll Switch Gun</span>
                <span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-600 text-slate-200 font-mono-num">F</kbd> Enter/Exit Vehicle</span>
              </div>
            </>
          )}

          {tab === 'models' && (
            <div className="space-y-4">
              {statusMsg && (
                <div className="px-3.5 py-2.5 rounded-lg text-xs bg-cyan-500/15 border border-cyan-500/40 text-cyan-200">
                  {statusMsg}
                </div>
              )}

              {/* Main Character GLB */}
              <div className="p-4 rounded-lg bg-[#131b29] border border-slate-800 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <User className="w-5 h-5 text-cyan-400" />
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-white">Main Character (.FBX / .GLB / .GLTF)</h3>
                        {hud?.characterModel.isCustom && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[9px] font-bold uppercase">
                            Saved Permanently
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400">
                        Active: {hud?.characterModel.name || 'Built-in Saharanpur Hero'} ·{' '}
                        <span className="font-mono-num">{hud?.characterModel.triangles.toLocaleString() || '—'}</span> tris
                        {hud?.characterModel.bonesCount ? ` · ${hud.characterModel.bonesCount} bones` : ''}
                        {hud?.characterModel.isCustom && (hud.characterModel.isTPose ? ' · T-Pose' : ' · Rigged')}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={charInputRef}
                      type="file"
                      accept=".fbx,.glb,.gltf"
                      className="hidden"
                      onChange={(e) => handleFile(e, 'char')}
                    />
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => charInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload FBX/GLB
                    </button>
                    <button
                      type="button"
                      onClick={onResetCharacterGLB}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                    >
                      Default
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-slate-400">
                  Direct <span className="text-cyan-300 font-semibold">Mixamo FBX Binary (.fbx)</span> &amp; <span className="text-cyan-300 font-semibold">GLB</span> supported! All uploaded models &amp; clips are saved permanently and auto-reload every time you open the game.
                </p>

                {/* Separate Mixamo Animation Clip Uploader (Bulk + Per-Slot) */}
                {hud?.characterModel.isCustom && (
                  <div className="p-3 rounded-lg bg-[#0d1420] border border-cyan-500/25 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-cyan-200">Mixamo Animation Clips (.FBX / .GLB / .GLTF)</p>
                        <p className="text-[10px] text-slate-400">
                          Upload Mixamo FBX Binary clips (Without Skin or With Skin) — filename auto-maps or click any slot.
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          ref={clipBulkInputRef}
                          type="file"
                          accept=".fbx,.glb,.gltf"
                          multiple
                          className="hidden"
                          onChange={handleBulkClips}
                        />
                        <input
                          ref={clipSlotInputRef}
                          type="file"
                          accept=".fbx,.glb,.gltf"
                          className="hidden"
                          onChange={handleSingleSlotClip}
                        />
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => clipBulkInputRef.current?.click()}
                          className="px-2.5 py-1.5 rounded-md text-[11px] font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 flex items-center gap-1 cursor-pointer"
                        >
                          <Upload className="w-3 h-3" />
                          Upload Clips
                        </button>
                        <button
                          type="button"
                          onClick={onRotateCharacterFacing}
                          className="px-2.5 py-1.5 rounded-md text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
                        >
                          Facing: {hud.characterModel.facingOffsetDeg || 0}°
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {ANIM_PREVIEW_LIST.map((slot) => {
                        const src = hud.characterModel.clipSources?.[slot];
                        return (
                          <div
                            key={slot}
                            className="flex items-center justify-between gap-1 px-2 py-1.5 rounded-md bg-slate-900/90 border border-slate-800"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setPendingSlot(slot);
                                clipSlotInputRef.current?.click();
                              }}
                              className="flex-1 text-left flex items-center gap-1.5 text-[11px] text-slate-200 hover:text-cyan-300 capitalize cursor-pointer truncate"
                            >
                              <Upload className="w-2.5 h-2.5 shrink-0 text-slate-400" />
                              <span className="truncate">{slot}</span>
                            </button>
                            {src === 'uploaded' ? (
                              <button
                                type="button"
                                onClick={() => onClearCharacterAnimClip(slot)}
                                className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 hover:bg-rose-500/25 hover:text-rose-200 cursor-pointer"
                                title="Clear uploaded clip"
                              >
                                CLIP ×
                              </button>
                            ) : src === 'embedded' ? (
                              <span className="text-[9px] font-bold px-1 py-0.5 rounded bg-sky-500/20 text-sky-300">EMB</span>
                            ) : (
                              <span className="text-[9px] font-medium px-1 py-0.5 rounded bg-slate-800 text-slate-400">AUTO</span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Test Animation Buttons */}
                <div className="pt-1">
                  <p className="text-[11px] font-semibold text-slate-300 mb-2">Preview Animations on Character:</p>
                  <div className="flex flex-wrap gap-1.5">
                    {ANIM_PREVIEW_LIST.map((anim) => (
                      <button
                        key={anim}
                        type="button"
                        onClick={() => {
                          onTestAnim(anim);
                          onClose();
                        }}
                        className="px-2.5 py-1 rounded-md text-[11px] font-medium bg-slate-800 hover:bg-cyan-500/25 hover:text-cyan-200 border border-slate-700 text-slate-200 flex items-center gap-1 capitalize cursor-pointer"
                      >
                        <Play className="w-2.5 h-2.5" />
                        {anim}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Car / Vehicle GLB */}
              <div className="p-4 rounded-lg bg-[#131b29] border border-slate-800 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <Car className="w-5 h-5 text-amber-400" />
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-white">Vehicle / Car (.FBX / .GLB / .GLTF)</h3>
                        {hud?.carModel.isCustom && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[9px] font-bold uppercase">
                            Saved Permanently
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400">
                        Active: {hud?.carModel.name || 'UP-11 Scorpio Beast'} ·{' '}
                        <span className="font-mono-num">{hud?.carModel.triangles.toLocaleString() || '—'}</span> tris
                        {hud?.carModel.wheelCount ? ` · ${hud.carModel.wheelCount} wheels centered` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={carInputRef}
                      type="file"
                      accept=".glb,.gltf,.fbx"
                      className="hidden"
                      onChange={(e) => handleFile(e, 'car')}
                    />
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => carInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload GLB
                    </button>
                    <button
                      type="button"
                      onClick={onResetCarGLB}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                    >
                      Default
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-slate-400">
                  Auto-aligned along +Z forward and scaled to 4.45m. Each wheel pivot is re-centered at its exact axle bounds outside the sprung body roll so tyres spin smoothly on the road with Ackermann steering and never rise above the car.
                </p>
              </div>

              {/* Guns Pack Auto-Splitter (.FBX / .GLB / .GLTF) */}
              <div className="p-4 rounded-lg bg-[#131b29] border border-slate-800 space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center">
                      <Crosshair className="w-5 h-5 text-emerald-300" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-white">Guns Pack (.FBX / .GLB / .GLTF)</h3>
                        {hud?.weaponPackName && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[9px] font-bold uppercase">
                            Saved Permanently
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400">
                        {hud?.weaponPackName
                          ? `${hud.weaponPackName} · ${hud.weaponSlots?.length || 0} guns split & placed across Saharanpur`
                          : 'Upload a multi-gun pack to auto-split every gun & scatter pickups in city'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={weaponPackInputRef}
                      type="file"
                      accept=".glb,.gltf,.fbx"
                      className="hidden"
                      onChange={(e) => handleFile(e, 'weapons')}
                    />
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => weaponPackInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Upload Guns Pack
                    </button>
                    {hud?.weaponPackName && (
                      <button
                        type="button"
                        onClick={onResetWeaponPack}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
                {hud?.weaponSlots && hud.weaponSlots.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {hud.weaponSlots.map((w, idx) => {
                      const active = idx === (hud.activeWeaponIndex ?? 0);
                      return (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => onSelectWeapon(idx)}
                          className={`px-2 py-1 rounded text-[11px] font-semibold border cursor-pointer transition-colors ${
                            active
                              ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                              : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-slate-500'
                          }`}
                        >
                          <span className="font-mono-num text-emerald-400 mr-1">{idx + 1}.</span>
                          {w.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'world' && (
            <div className="space-y-4">
              <div className="p-4 rounded-lg bg-[#131b29] border border-slate-800 space-y-2.5">
                <p className="text-xs font-semibold text-slate-300">Saharanpur Time &amp; Dynamic Weather</p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                  {(
                    [
                      { id: 'morning', label: 'Morning' },
                      { id: 'afternoon', label: 'Afternoon' },
                      { id: 'golden', label: 'Golden Hr' },
                      { id: 'sunset', label: 'Sunset' },
                      { id: 'night', label: 'Night' },
                      { id: 'cloudy', label: 'Cloudy' },
                      { id: 'fog', label: 'Winter Fog' },
                      { id: 'rain', label: 'Light Rain' },
                      { id: 'heavy_rain', label: 'Heavy Rain' },
                      { id: 'monsoon', label: 'Monsoon' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, timeOfDay: item.id })}
                      className={`py-2 px-1.5 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                        settings.timeOfDay === item.id || (item.id === 'afternoon' && settings.timeOfDay === 'day')
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                          : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-lg bg-[#131b29] border border-slate-800 space-y-2.5">
                <p className="text-xs font-semibold text-slate-300">Graphics Quality</p>
                <div className="grid grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'low', label: 'Low' },
                      { id: 'medium', label: 'Medium' },
                      { id: 'high', label: 'High' },
                      { id: 'ultra', label: 'Ultra' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, graphics: item.id })}
                      className={`py-2.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                        settings.graphics === item.id || (item.id === 'medium' && settings.graphics === 'balanced')
                          ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                          : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-lg bg-[#131b29] border border-slate-800 space-y-2.5">
                <p className="text-xs font-semibold text-slate-300">Camera View</p>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'tpp', label: 'Third-Person (TPP)' },
                      { id: 'fpp', label: 'First-Person (FPP)' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onUpdateSettings({ ...settings, cameraMode: item.id })}
                      className={`py-2.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                        settings.cameraMode === item.id
                          ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                          : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'audio' && (
            <div className="space-y-4">
              <div className="p-4 rounded-lg bg-[#131b29] border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">Master Volume</span>
                  <span className="font-mono-num text-xs text-cyan-300">
                    {settings.muted ? 'MUTED' : `${Math.round(settings.masterVolume * 100)}%`}
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={settings.masterVolume}
                  onChange={(e) => onUpdateSettings({ ...settings, masterVolume: parseFloat(e.target.value), muted: false })}
                  className="w-full sre-slider"
                />
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, muted: !settings.muted })}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold border cursor-pointer ${
                      settings.muted
                        ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                        : 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                    }`}
                  >
                    {settings.muted ? 'Unmute Audio' : 'Sound Active'}
                  </button>
                  <button
                    type="button"
                    onClick={onTestHorn}
                    className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400 cursor-pointer"
                  >
                    Test UP-11 Horn
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

import { useCallback, useEffect, useRef, useState } from 'react';
import { CityMapsModal } from './components/CityMapsModal';
import { DrivingControls } from './components/DrivingControls';
import { GameHUD } from './components/GameHUD';
import { GarageModal } from './components/GarageModal';
import { LobbyScreen } from './components/LobbyScreen';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OnFootControls } from './components/OnFootControls';
import { SettingsModal, type SettingsTab } from './components/SettingsModal';
import { ShopModal } from './components/ShopModal';
import { SaharanpurGameEngine } from './game/engine';
import { createDefaultLayout, loadSavedSettings, saveSettings } from './game/hudDefaults';
import type {
  CharacterAnimState,
  CustomMapSlotId,
  DrivingControlId,
  GameSettings,
  HUDSnapshot,
  InputState,
  OnFootControlId,
  VehicleCategory,
  VehicleKind,
} from './game/types';

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<SaharanpurGameEngine | null>(null);
  const inputProxyRef = useRef<InputState>({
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
  });

  const [settings, setSettings] = useState<GameSettings>(() => loadSavedSettings());
  const [hud, setHud] = useState<HUDSnapshot | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('controls');
  const [garageOpen, setGarageOpen] = useState(false);
  const [mapsOpen, setMapsOpen] = useState(false);
  const [shopOpen, setShopOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);

  // Initialize isolated 3D engine once
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const engine = new SaharanpurGameEngine(
      el,
      settings,
      (snapshot) => setHud(snapshot),
      {
        onOpenShop: () => setShopOpen(true),
        onOpenSettings: () => {
          setSettingsTab('controls');
          setSettingsOpen(true);
        },
      },
    );
    engineRef.current = engine;
    inputProxyRef.current = engine.touchInput;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applySettings = useCallback((next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
    engineRef.current?.updateSettings(next);
  }, []);

  const handleMoveOnFoot = useCallback((id: OnFootControlId, xPct: number, yPct: number) => {
    setSettings((prev) => {
      const next: GameSettings = {
        ...prev,
        layout: {
          ...prev.layout,
          onFoot: {
            ...prev.layout.onFoot,
            [id]: { ...prev.layout.onFoot[id], xPct, yPct },
          },
        },
      };
      saveSettings(next);
      return next;
    });
  }, []);

  const handleMoveDriving = useCallback((id: DrivingControlId, xPct: number, yPct: number) => {
    setSettings((prev) => {
      const next: GameSettings = {
        ...prev,
        layout: {
          ...prev.layout,
          driving: {
            ...prev.layout.driving,
            [id]: { ...prev.layout.driving[id], xPct, yPct },
          },
        },
      };
      saveSettings(next);
      return next;
    });
  }, []);

  const handleResetLayout = useCallback(() => {
    setSettings((prev) => {
      const next: GameSettings = {
        ...prev,
        layout: createDefaultLayout(),
      };
      saveSettings(next);
      engineRef.current?.updateSettings(next);
      return next;
    });
  }, []);

  const handleAttachMinimap = useCallback((canvas: HTMLCanvasElement | null) => {
    engineRef.current?.setMinimapCanvas(canvas);
  }, []);

  const openSettingsWith = useCallback((tab: SettingsTab) => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }, []);

  const isPlaying = hud?.phase === 'playing';
  const showControls = isPlaying && settings.showControlsOnDesktop && !settingsOpen && !shopOpen && !garageOpen && !mapsOpen;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#0b0e14]">
      {/* Isolated full-bleed WebGL canvas container (never re-rendered on UI updates) */}
      <div ref={mountRef} className="fixed inset-0 w-screen h-screen" />

      {/* FF-Style 3D Lobby over live Ghanta Ghar Golden Sunset Podium */}
      {(!hud || hud.phase === 'title') && !settingsOpen && !garageOpen && !mapsOpen && (
        <LobbyScreen
          hud={hud}
          muted={settings.muted}
          onStart={(missionIdx) => engineRef.current?.startGame(missionIdx)}
          onOpenGarage={() => setGarageOpen(true)}
          onOpenMaps={() => setMapsOpen(true)}
          onOpenCharacter={() => openSettingsWith('models')}
          onOpenSettings={() => openSettingsWith('controls')}
          onToggleMute={() => applySettings({ ...settings, muted: !settings.muted })}
          onSelectMission={(idx) => engineRef.current?.selectMission(idx)}
          onUpdateName={(name) => engineRef.current?.updateProfileName(name)}
        />
      )}

      {/* Playing Perimeter HUD */}
      {hud && hud.phase !== 'title' && (
        <GameHUD
          hud={hud}
          onAttachMinimap={handleAttachMinimap}
          editMode={editMode}
          onExitEditMode={() => setEditMode(false)}
        />
      )}

      {/* Exact Photo-Matched Controls (Driving = Photo 1, On-Foot = Photo 2) */}
      {showControls && hud?.mode === 'vehicle' && (
        <DrivingControls
          layout={settings.layout}
          inputRef={inputProxyRef}
          steeringWheelDeg={hud.steeringWheelDeg}
          speedKmh={hud.speedKmh}
          editMode={editMode}
          onMoveControl={handleMoveDriving}
          onExitVehicle={() => engineRef.current?.exitVehicle()}
          onHornPulse={() => engineRef.current?.triggerHornPulse()}
          onToggleFPP={() => engineRef.current?.toggleCameraMode()}
          onOpenSettings={() => openSettingsWith('controls')}
        />
      )}

      {showControls && hud?.mode === 'foot' && (
        <OnFootControls
          layout={settings.layout}
          hud={hud}
          muted={settings.muted}
          editMode={editMode}
          inputRef={inputProxyRef}
          onMoveControl={handleMoveOnFoot}
          onToggleFPP={() => engineRef.current?.toggleCameraMode()}
          onOpenGLB={() => openSettingsWith('models')}
          onMedkit={() => engineRef.current?.useMedkit()}
          onGrenade={() => engineRef.current?.throwGrenade()}
          onReload={() => engineRef.current?.reload()}
          onCrouch={() => engineRef.current?.toggleCrouch()}
          onProne={() => engineRef.current?.toggleProne()}
          onJump={() => engineRef.current?.jumpOrExitParachute()}
          onCancel={() => engineRef.current?.cancelAction()}
          onCarry={() => engineRef.current?.toggleCarry()}
          onParachute={() => engineRef.current?.deployParachute()}
          onOpenDoor={() => engineRef.current?.openNearDoor()}
          onOpenShop={() => setShopOpen(true)}
          onEnterVehicle={() => engineRef.current?.enterNearestVehicle()}
          onMic={() => engineRef.current?.triggerVoiceEmote()}
          onToggleMute={() => applySettings({ ...settings, muted: !settings.muted })}
          onOpenSettings={() => openSettingsWith('controls')}
        />
      )}

      {/* Pause Overlay */}
      {hud?.phase === 'paused' && !settingsOpen && !shopOpen && !garageOpen && !mapsOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-xs rounded-xl bg-[#0e141f] border border-slate-700 p-6 text-center space-y-4 shadow-2xl">
            <h2 className="font-display text-2xl font-bold tracking-wider text-white">PAUSED</h2>
            <p className="text-xs text-slate-400">Saharanpur VI · {hud.district}</p>
            <div className="flex flex-col gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => engineRef.current?.setPaused(false)}
                className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm cursor-pointer"
              >
                Resume
              </button>
              <button
                type="button"
                onClick={() => setGarageOpen(true)}
                className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-amber-300 font-semibold text-sm cursor-pointer"
              >
                Garage (Auto / Bike / Car / Bus)
              </button>
              <button
                type="button"
                onClick={() => setMapsOpen(true)}
                className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 font-semibold text-sm cursor-pointer"
              >
                City Maps (4 Custom Slots)
              </button>
              <button
                type="button"
                onClick={() => openSettingsWith('models')}
                className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-sm cursor-pointer"
              >
                Character FBX/GLB &amp; Clips
              </button>
              <button
                type="button"
                onClick={() => openSettingsWith('controls')}
                className="w-full py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-sm cursor-pointer"
              >
                Control Settings
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.respawnPlayer()}
                className="w-full py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 font-medium text-xs cursor-pointer"
              >
                Respawn at Ghanta Ghar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings & Custom GLB Modal */}
      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        settings={settings}
        hud={hud}
        editMode={editMode}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={applySettings}
        onResetLayout={handleResetLayout}
        onToggleEditMode={() => setEditMode((v) => !v)}
        onLoadCharacterGLB={(file: File) =>
          engineRef.current ? engineRef.current.loadCharacterModel(file) : Promise.reject(new Error('Engine not ready'))
        }
        onResetCharacterGLB={() => engineRef.current?.resetCharacterModel()}
        onLoadCharacterAnimClip={(file: File, slot?: CharacterAnimState) =>
          engineRef.current
            ? engineRef.current.loadCharacterAnimClip(file, slot)
            : Promise.reject(new Error('Engine not ready'))
        }
        onLoadCharacterAnimClipsBulk={(files: File[]) =>
          engineRef.current
            ? engineRef.current.loadCharacterAnimClipsBulk(files)
            : Promise.reject(new Error('Engine not ready'))
        }
        onClearCharacterAnimClip={(slot: CharacterAnimState) => engineRef.current?.clearCharacterAnimClip(slot)}
        onRotateCharacterFacing={() => engineRef.current?.rotateCustomCharacterFacing()}
        onLoadCarGLB={(file: File) =>
          engineRef.current ? engineRef.current.loadCarModel(file) : Promise.reject(new Error('Engine not ready'))
        }
        onResetCarGLB={() => engineRef.current?.resetCarModel()}
        onLoadWeaponPack={(file: File) =>
          engineRef.current ? engineRef.current.loadWeaponPack(file) : Promise.reject(new Error('Engine not ready'))
        }
        onResetWeaponPack={() => engineRef.current?.resetWeaponPack()}
        onSelectWeapon={(index: number) => engineRef.current?.selectWeaponIndex(index)}
        onTestAnim={(anim: CharacterAnimState) => engineRef.current?.testCharacterAnimation(anim)}
        onTestHorn={() => engineRef.current?.triggerHornPulse()}
      />

      {/* Garage Modal (Auto / Bike / Car / Bus + Custom .FBX/.GLB Upload) */}
      <GarageModal
        open={garageOpen}
        selectedKind={hud?.profile.selectedVehicleKind ?? 'suv'}
        fleetModels={
          hud?.fleetModels ?? {
            car: { name: 'UP-11 Scorpio Beast', isCustom: false, triangles: 0, animations: [], mappedParts: [] },
            bike: { name: 'Royal Enfield Bullet 350', isCustom: false, triangles: 0, animations: [], mappedParts: [] },
            auto: { name: 'UP-11 Bajaj RE Auto', isCustom: false, triangles: 0, animations: [], mappedParts: [] },
            bus: { name: 'UP Roadways Express Bus', isCustom: false, triangles: 0, animations: [], mappedParts: [] },
          }
        }
        onClose={() => setGarageOpen(false)}
        onSelectVehicle={(kind: VehicleKind) => {
          void engineRef.current?.selectLobbyVehicle(kind);
        }}
        onUploadModel={(category: VehicleCategory, file: File) =>
          engineRef.current
            ? engineRef.current.loadVehicleCategoryModel(category, file)
            : Promise.reject(new Error('Engine not ready'))
        }
        onResetModel={(category: VehicleCategory) => engineRef.current?.resetVehicleCategoryModel(category)}
      />

      {/* 4-Slot Custom City Maps Hub */}
      <CityMapsModal
        open={mapsOpen}
        activeSlot={hud?.activeMapSlot ?? 0}
        slots={hud?.mapSlots ?? []}
        onClose={() => setMapsOpen(false)}
        onActivateSlot={(slot: 0 | CustomMapSlotId) =>
          engineRef.current ? engineRef.current.activateMapSlot(slot) : Promise.resolve()
        }
        onUploadMap={(slot: CustomMapSlotId, file: File) =>
          engineRef.current
            ? engineRef.current.uploadCustomMap(slot, file)
            : Promise.reject(new Error('Engine not ready'))
        }
        onDeleteSlot={(slot: CustomMapSlotId) => engineRef.current?.deleteCustomMapSlot(slot)}
        onChangeScale={(slot: CustomMapSlotId, scale: number) =>
          engineRef.current ? engineRef.current.setCustomMapScale(slot, scale) : Promise.resolve()
        }
      />

      {/* Shop Modal */}
      <ShopModal
        open={shopOpen}
        cash={hud?.cash ?? 0}
        onClose={() => setShopOpen(false)}
        onBuy={(id: string, price: number, vehicleKind?: VehicleKind) =>
          engineRef.current?.buyShopItem(id, price, vehicleKind) ?? false
        }
      />

      <OfflineIndicator />
    </div>
  );
}

import React, { useEffect, useRef } from 'react';
import { MapPin, Star } from 'lucide-react';
import type { HUDSnapshot } from '../game/types';

interface GameHUDProps {
  hud: HUDSnapshot;
  onAttachMinimap: (canvas: HTMLCanvasElement | null) => void;
  editMode: boolean;
  onExitEditMode: () => void;
}

export const GameHUD: React.FC<GameHUDProps> = ({ hud, onAttachMinimap, editMode, onExitEditMode }) => {
  const miniRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    onAttachMinimap(miniRef.current);
    return () => onAttachMinimap(null);
  }, [onAttachMinimap]);

  return (
    <div className="fixed inset-0 pointer-events-none z-10 overflow-hidden">
      {/* Screen damage / heal edge flashes */}
      {hud.hitFlash > 0.02 && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            boxShadow: `inset 0 0 90px rgba(239, 68, 68, ${hud.hitFlash * 0.65})`,
          }}
        />
      )}
      {hud.healFlash > 0.02 && (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            boxShadow: `inset 0 0 80px rgba(34, 197, 94, ${hud.healFlash * 0.45})`,
          }}
        />
      )}

      {/* Center Crosshair when aiming / on foot */}
      {hud.mode === 'foot' && (
        <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none">
          <div className={`relative transition-transform duration-100 ${hud.aiming ? 'scale-125' : 'scale-90 opacity-70'}`}>
            <span className="block w-1.5 h-1.5 rounded-full bg-white shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
            {hud.aiming && (
              <>
                <span className="absolute -left-3.5 top-1/2 -translate-y-1/2 w-2.5 h-0.5 bg-cyan-300" />
                <span className="absolute -right-3.5 top-1/2 -translate-y-1/2 w-2.5 h-0.5 bg-cyan-300" />
                <span className="absolute left-1/2 -translate-x-1/2 -top-3.5 h-2.5 w-0.5 bg-cyan-300" />
                <span className="absolute left-1/2 -translate-x-1/2 -bottom-3.5 h-2.5 w-0.5 bg-cyan-300" />
              </>
            )}
          </div>
        </div>
      )}

      {/* Top-Left: Live Saharanpur Minimap + HP/Armor + District */}
      <div className="fixed top-3 left-3 flex flex-col gap-1.5">
        <div className="w-[144px] h-[112px] sm:w-[168px] sm:h-[126px] rounded-lg overflow-hidden border-2 border-slate-700/90 bg-[#0b1019] shadow-lg relative">
          <canvas ref={miniRef} width={168} height={126} className="w-full h-full block" />
          <div className="absolute top-1 right-1.5 text-[9px] font-bold text-cyan-200 drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
            {hud.weatherLabel || ''}
          </div>
          <div className="absolute bottom-1 left-1.5 right-1.5 flex items-center justify-between text-[10px] font-semibold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] truncate">
            <span className="truncate">{hud.district}</span>
          </div>
        </div>
        {/* HP & Armor compact bars */}
        <div className="w-[144px] sm:w-[168px] flex flex-col gap-1">
          <div className="h-2 rounded-sm bg-slate-900/90 border border-slate-700 overflow-hidden">
            <div className="h-full bg-emerald-400 transition-all duration-150" style={{ width: `${(hud.hp / hud.maxHp) * 100}%` }} />
          </div>
          <div className="h-1.5 rounded-sm bg-slate-900/90 border border-slate-700 overflow-hidden">
            <div className="h-full bg-sky-400 transition-all duration-150" style={{ width: `${hud.armor}%` }} />
          </div>
        </div>
      </div>

      {/* Top-Center: Active Mission GPS + Toast */}
      <div className="fixed top-3 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5 max-w-[46vw]">
        {hud.mission && (
          <div className="px-3.5 py-1.5 rounded-md bg-[#0b1019]/90 border border-amber-400/50 text-xs text-slate-100 flex items-center gap-2 whitespace-nowrap shadow-lg">
            <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="font-semibold truncate">{hud.mission.title}</span>
            <span className="font-mono-num text-amber-300">
              {hud.gpsDistanceM && hud.gpsDistanceM > 0 ? hud.gpsDistanceM : hud.mission.distance}m
            </span>
            {hud.gpsStreet && (
              <span className="hidden md:inline text-[10px] text-sky-300 border-l border-slate-700 pl-2">
                via {hud.gpsStreet}
              </span>
            )}
          </div>
        )}
        {hud.toast && (
          <div className="px-3.5 py-1 rounded-md bg-[#0b1019]/92 border border-cyan-500/40 text-xs font-medium text-cyan-200 whitespace-nowrap shadow-md">
            {hud.toast}
          </div>
        )}
      </div>

      {/* Top-Right (below utility buttons): Cash + Wanted Stars + Driving Speedometer */}
      <div className="fixed top-14 right-3 flex flex-col items-end gap-1.5">
        <div className="font-mono-num text-lg sm:text-xl font-bold text-emerald-400 drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]">
          ₹{hud.cash.toLocaleString()}
        </div>
        <div className="flex items-center gap-0.5">
          {[1, 2, 3, 4, 5].map((i) => (
            <Star
              key={i}
              className={`w-4 h-4 ${i <= hud.wantedLevel ? 'text-amber-400 fill-amber-400' : 'text-slate-600/60'}`}
            />
          ))}
        </div>

        {/* Driving Digital Speedometer (crisp non-blurred readout) */}
        {hud.mode === 'vehicle' && (
          <div className="mt-2 px-3 py-2 rounded-lg bg-[#0b1019]/90 border border-slate-700 text-right shadow-lg">
            <div className="flex items-baseline gap-1.5 justify-end">
              <span className="font-mono-num text-2xl sm:text-3xl font-bold text-white leading-none">{hud.speedKmh}</span>
              <span className="text-[10px] font-semibold text-slate-400">KM/H</span>
            </div>
            <div className="mt-1 flex items-center justify-end gap-2 text-[10px] font-mono-num">
              <span className="text-amber-400 font-bold">G:{hud.gear}</span>
              <div className="w-16 h-1.5 bg-slate-800 rounded-sm overflow-hidden">
                <div
                  className={`h-full ${hud.rpmRatio > 0.8 ? 'bg-red-500' : 'bg-cyan-400'}`}
                  style={{ width: `${Math.round(hud.rpmRatio * 100)}%` }}
                />
              </div>
            </div>
            <div className="mt-1 flex items-center justify-end gap-2 text-[10px] font-mono-num text-slate-300">
              <span>STR {hud.steeringWheelDeg > 0 ? `+${hud.steeringWheelDeg}` : hud.steeringWheelDeg}°</span>
              {hud.slipRatio > 0.24 && <span className="text-amber-300 font-bold">DRIFT</span>}
            </div>
          </div>
        )}

        {/* Foot Ammo & Active Weapon indicator */}
        {hud.mode === 'foot' && (
          <div className="mt-1 text-right font-mono-num text-xs text-slate-100 drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
            {hud.weaponSlots && hud.weaponSlots.length > 0 && (
              <div className="text-[10px] font-semibold text-emerald-300 mb-0.5">
                [{(hud.activeWeaponIndex ?? 0) + 1}] {hud.weaponSlots[hud.activeWeaponIndex ?? 0]?.name}
              </div>
            )}
            {hud.reloading ? (
              <span className="text-amber-300 font-bold">Reloading...</span>
            ) : (
              <span>
                <span className="text-base font-bold">{hud.ammo}</span>
                <span className="text-slate-400"> / {hud.reserveAmmo}</span>
              </span>
            )}
          </div>
        )}

        {/* Subtle PC Free-Look Mouse Lock Indicator */}
        <div className="hidden md:flex items-center gap-1 mt-1 px-2 py-0.5 rounded bg-[#0b1019]/80 border border-slate-700/80 text-[10px] text-slate-300">
          <kbd className="text-cyan-300 font-mono-num font-bold">`</kbd>
          <span>{hud.pointerLocked ? 'Mouse Locked' : 'Free-Look'}</span>
        </div>
      </div>

      {/* Edit Layout Mode Banner */}
      {editMode && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 pointer-events-auto z-40 flex items-center gap-3 px-4 py-2 rounded-lg bg-[#0b1019] border-2 border-cyan-400 shadow-xl">
          <span className="text-xs font-semibold text-cyan-200 whitespace-nowrap">
            Drag any button to reposition · Saved automatically
          </span>
          <button
            type="button"
            onClick={onExitEditMode}
            className="px-3 py-1 rounded-md text-xs font-bold bg-cyan-400 text-slate-950 hover:bg-cyan-300 cursor-pointer"
          >
            Done
          </button>
        </div>
      )}
    </div>
  );
};

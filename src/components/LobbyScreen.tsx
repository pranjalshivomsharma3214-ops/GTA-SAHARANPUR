import React, { useState } from 'react';
import {
  CarFront,
  CheckCircle2,
  Compass,
  Flag,
  Map as MapIcon,
  Maximize2,
  Play,
  Settings,
  Shield,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { HUDSnapshot, MissionInfo } from '../game/types';
import { PWAInstallButton } from './PWAInstallButton';

interface LobbyScreenProps {
  hud: HUDSnapshot | null;
  muted: boolean;
  onStart: (missionIdx?: number) => void;
  onOpenGarage: () => void;
  onOpenMaps: () => void;
  onOpenCharacter: () => void;
  onOpenSettings: () => void;
  onToggleMute: () => void;
  onSelectMission: (idx: number) => void;
  onUpdateName: (name: string) => void;
}

type LobbyDrawer = 'none' | 'missions' | 'profile';

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  hud,
  muted,
  onStart,
  onOpenGarage,
  onOpenMaps,
  onOpenCharacter,
  onOpenSettings,
  onToggleMute,
  onSelectMission,
  onUpdateName,
}) => {
  const [drawer, setDrawer] = useState<LobbyDrawer>('none');
  const [draftName, setDraftName] = useState(hud?.profile.name ?? 'UP-11 Rider');

  const profile = hud?.profile ?? {
    name: 'UP-11 Rider',
    level: 1,
    xp: 120,
    distanceKm: 0,
    stuntsLanded: 0,
    selectedVehicleKind: 'suv',
  };
  const xpPct = Math.min(100, Math.round((profile.xp / 500) * 100));
  const cash = hud?.cash ?? 12500;
  const missions: MissionInfo[] = hud?.missionsList ?? [];
  const activeMission = hud?.mission;

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };

  return (
    <div className="fixed inset-0 z-30 pointer-events-none select-none flex flex-col justify-between p-4 sm:p-5 text-white">
      {/* === TOP BAR === */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left: FF-Style Profile Banner */}
        <button
          type="button"
          onClick={() => {
            setDraftName(profile.name);
            setDrawer((d) => (d === 'profile' ? 'none' : 'profile'));
          }}
          className="pointer-events-auto flex items-center gap-3 pr-4 pl-2 py-2 rounded-lg bg-[#0d131f]/88 border border-amber-400/50 hover:border-amber-300 shadow-lg cursor-pointer transition-colors"
        >
          <div className="w-11 h-11 rounded-md bg-amber-500 flex flex-col items-center justify-center text-slate-950 font-black leading-none shrink-0">
            <span className="text-[9px] tracking-wider">UP-11</span>
            <span className="text-lg font-mono-num">{profile.level}</span>
          </div>
          <div className="text-left min-w-[120px]">
            <div className="flex items-center gap-2">
              <span className="font-display text-sm font-bold tracking-wide text-white leading-none">
                {profile.name}
              </span>
            </div>
            <div className="w-32 h-1.5 rounded-full bg-slate-800 mt-1.5 overflow-hidden">
              <div className="h-full bg-amber-400" style={{ width: `${xpPct}%` }} />
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono-num text-slate-300 mt-0.5">
              <span>LVL {profile.level}</span>
              <span>{profile.xp}/500 XP</span>
            </div>
          </div>
        </button>

        {/* Top-Center: Brand Title Emblem */}
        <div className="hidden md:flex flex-col items-center">
          <h1 className="font-display text-2xl font-black tracking-[0.18em] text-amber-300 drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]">
            SAHARANPUR VI
          </h1>
          <span className="text-[10px] font-semibold uppercase tracking-[0.26em] text-slate-200 drop-shadow">
            GHANTA GHAR · GOLDEN SUNSET LOBBY
          </span>
        </div>

        {/* Top-Right: Install App + Cash + Audio + Fullscreen + Settings */}
        <div className="pointer-events-auto flex items-center gap-2">
          <PWAInstallButton />
          <div className="px-3 py-1.5 rounded-lg bg-[#0d131f]/88 border border-emerald-500/45 font-mono-num text-sm font-bold text-emerald-400">
            ₹{cash.toLocaleString()}
          </div>
          <button
            type="button"
            onClick={onToggleMute}
            className="w-9 h-9 rounded-lg flex items-center justify-center bg-[#0d131f]/88 hover:bg-slate-800 border border-slate-700 cursor-pointer"
            aria-label="Toggle Mute"
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-sky-300" />}
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="hidden sm:flex w-9 h-9 rounded-lg items-center justify-center bg-[#0d131f]/88 hover:bg-slate-800 border border-slate-700 cursor-pointer"
            aria-label="Toggle Fullscreen"
          >
            <Maximize2 className="w-4 h-4 text-slate-200" />
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="w-9 h-9 rounded-lg flex items-center justify-center bg-[#0d131f]/88 hover:bg-slate-800 border border-slate-700 cursor-pointer"
            aria-label="Settings"
          >
            <Settings className="w-4 h-4 text-amber-300" />
          </button>
        </div>
      </div>

      {/* === MIDDLE: LEFT NAV RAIL + OPTIONAL DRAWERS (Center 3D podium stays wide open!) === */}
      <div className="flex items-center gap-3 my-auto">
        <nav className="pointer-events-auto flex flex-col gap-2 w-20 sm:w-24">
          {[
            { id: 'lobby', label: 'Lobby', icon: <Shield className="w-4 h-4" />, active: drawer === 'none', onClick: () => setDrawer('none') },
            { id: 'garage', label: 'Garage', icon: <CarFront className="w-4 h-4" />, active: false, onClick: onOpenGarage },
            { id: 'maps', label: 'Maps (4)', icon: <MapIcon className="w-4 h-4" />, active: false, onClick: onOpenMaps },
            {
              id: 'missions',
              label: 'Missions',
              icon: <Flag className="w-4 h-4" />,
              active: drawer === 'missions',
              onClick: () => setDrawer((d) => (d === 'missions' ? 'none' : 'missions')),
            },
            {
              id: 'profile',
              label: 'Profile',
              icon: <User className="w-4 h-4" />,
              active: drawer === 'profile',
              onClick: () => {
                setDraftName(profile.name);
                setDrawer((d) => (d === 'profile' ? 'none' : 'profile'));
              },
            },
            { id: 'character', label: 'Character', icon: <Compass className="w-4 h-4" />, active: false, onClick: onOpenCharacter },
          ].map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={btn.onClick}
              className={`flex flex-col items-center justify-center gap-1 py-2.5 rounded-lg border text-[10px] font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                btn.active
                  ? 'bg-amber-500 text-slate-950 border-amber-300'
                  : 'bg-[#0d131f]/88 hover:bg-slate-800/95 text-slate-100 border-slate-700/80'
              }`}
            >
              {btn.icon}
              <span>{btn.label}</span>
            </button>
          ))}
        </nav>

        {/* Missions Drawer */}
        {drawer === 'missions' && (
          <div className="pointer-events-auto w-72 sm:w-80 max-h-[58vh] flex flex-col rounded-xl bg-[#0d131f]/95 border border-slate-700 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-3.5 py-2.5 bg-[#090e16] border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Flag className="w-4 h-4 text-amber-400" />
                <span className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  Saharanpur Missions ({hud?.completedMissions ?? 0}/{missions.length})
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDrawer('none')}
                className="p-1 rounded hover:bg-slate-800 cursor-pointer"
                aria-label="Close Missions"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5 sre-scroll">
              {missions.map((m, idx) => {
                const isCurrent = activeMission?.id === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      onSelectMission(idx);
                      onStart(idx);
                    }}
                    className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-amber-500/15 border-amber-400/70'
                        : 'bg-[#131b29] border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-bold text-white leading-tight">{m.title}</span>
                      {m.completed ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <span className="font-mono-num text-[10px] font-bold text-emerald-400 shrink-0">
                          ₹{m.reward.toLocaleString()}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-slate-400 mt-1">
                      <span>{m.district}</span>
                      <span className="font-mono-num">{m.distance}m</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Profile Drawer */}
        {drawer === 'profile' && (
          <div className="pointer-events-auto w-72 sm:w-80 rounded-xl bg-[#0d131f]/95 border border-slate-700 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-3.5 py-2.5 bg-[#090e16] border-b border-slate-800">
              <div className="flex items-center gap-2">
                <User className="w-4 h-4 text-sky-400" />
                <span className="text-xs font-bold uppercase tracking-wider text-sky-300">Rider Profile</span>
              </div>
              <button
                type="button"
                onClick={() => setDrawer('none')}
                className="p-1 rounded hover:bg-slate-800 cursor-pointer"
                aria-label="Close Profile"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="p-4 space-y-3.5">
              <div>
                <label className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
                  Display Name
                </label>
                <div className="flex gap-2 mt-1">
                  <input
                    type="text"
                    value={draftName}
                    maxLength={20}
                    onChange={(e) => setDraftName(e.target.value)}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#131b29] border border-slate-700 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="button"
                    onClick={() => onUpdateName(draftName)}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    Save
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-center">
                <div className="p-2.5 rounded-lg bg-[#131b29] border border-slate-800">
                  <div className="text-lg font-mono-num font-black text-amber-400">{profile.level}</div>
                  <div className="text-[10px] uppercase text-slate-400">Level</div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#131b29] border border-slate-800">
                  <div className="text-lg font-mono-num font-black text-sky-400">{profile.distanceKm.toFixed(1)}</div>
                  <div className="text-[10px] uppercase text-slate-400">KM Driven</div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#131b29] border border-slate-800">
                  <div className="text-lg font-mono-num font-black text-emerald-400">
                    {hud?.completedMissions ?? 0}
                  </div>
                  <div className="text-[10px] uppercase text-slate-400">Missions</div>
                </div>
                <div className="p-2.5 rounded-lg bg-[#131b29] border border-slate-800">
                  <div className="text-lg font-mono-num font-black text-orange-400">{profile.stuntsLanded}</div>
                  <div className="text-[10px] uppercase text-slate-400">Stunts</div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* === BOTTOM BAR === */}
      <div className="flex items-end justify-between gap-4">
        <div className="hidden sm:block text-[11px] font-semibold uppercase tracking-widest text-slate-200/80 drop-shadow">
          Vinod Vihar · Sharda Nagar · Avas Vikas · Hari Mandir · Police Line · Malhipur Rd
        </div>

        <div className="flex-1 text-center text-[10px] uppercase tracking-[0.2em] text-amber-200/80 drop-shadow sm:flex-none">
          Drag screen to rotate
        </div>

        {/* Bottom-Right: Equipped Ride + Mode Tag + Bold Golden START Button */}
        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0d131f]/88 border border-slate-700 text-[11px]">
            <span className="uppercase tracking-wider text-slate-400 font-semibold">Ride:</span>
            <span className="font-bold text-amber-300 uppercase">{profile.selectedVehicleKind}</span>
            <span className="text-slate-600">|</span>
            <span className="text-sky-300 font-semibold">FREE ROAM</span>
          </div>
          <button
            type="button"
            onClick={() => onStart()}
            className="flex items-center justify-center gap-2.5 px-10 py-3.5 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-[0.98] text-slate-950 font-display text-lg font-black uppercase tracking-widest shadow-[0_6px_24px_rgba(245,158,11,0.45)] cursor-pointer transition-all"
          >
            <Play className="w-5 h-5 fill-slate-950" />
            <span>START</span>
          </button>
        </div>
      </div>
    </div>
  );
};

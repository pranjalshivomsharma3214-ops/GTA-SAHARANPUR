import React from 'react';
import { Box, Play, Settings } from 'lucide-react';

interface TitleScreenProps {
  onPlay: () => void;
  onOpenModels: () => void;
  onOpenSettings: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({ onPlay, onOpenModels, onOpenSettings }) => {
  return (
    <div className="fixed inset-0 z-30 flex flex-col justify-between p-6 sm:p-10 pointer-events-none bg-gradient-to-r from-[#090d16]/75 via-[#090d16]/25 to-transparent">
      {/* Top quiet brand header */}
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold tracking-[0.22em] text-amber-300/95 uppercase drop-shadow">
          UP-11 · Ghanta Ghar
        </span>
      </div>

      {/* Main Focal Lockup over calm negative space */}
      <div className="max-w-lg pointer-events-auto space-y-5">
        <svg viewBox="0 0 420 118" className="w-full max-w-[380px] drop-shadow-[0_6px_18px_rgba(0,0,0,0.85)]" aria-label="Saharanpur VI">
          <defs>
            <linearGradient id="sreGold" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fef3c7" />
              <stop offset="45%" stopColor="#f59e0b" />
              <stop offset="100%" stopColor="#ea580c" />
            </linearGradient>
          </defs>
          <text
            x="2"
            y="58"
            fill="#f8fafc"
            fontFamily="Chakra Petch, sans-serif"
            fontSize="54"
            fontWeight="700"
            letterSpacing="2"
          >
            SAHARANPUR
          </text>
          <rect x="2" y="70" width="210" height="4" fill="url(#sreGold)" rx="2" />
          <text
            x="226"
            y="108"
            fill="url(#sreGold)"
            fontFamily="Chakra Petch, sans-serif"
            fontSize="58"
            fontWeight="700"
            letterSpacing="4"
          >
            VI
          </text>
          <text
            x="4"
            y="99"
            fill="#e2e8f0"
            fontFamily="Plus Jakarta Sans, sans-serif"
            fontSize="14"
            fontWeight="600"
            letterSpacing="4"
            opacity="0.92"
          >
            GHANTA GHAR EDITION
          </text>
        </svg>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button
            type="button"
            onClick={onPlay}
            className="px-7 py-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display text-base font-bold tracking-wider flex items-center gap-2 shadow-[0_8px_24px_rgba(245,158,11,0.35)] transition-transform active:scale-95 cursor-pointer"
          >
            <Play className="w-5 h-5 fill-slate-950" />
            PLAY
          </button>

          <button
            type="button"
            onClick={onOpenModels}
            className="px-4 py-3.5 rounded-lg bg-[#0f172a]/90 hover:bg-slate-800 border border-slate-600 text-slate-100 text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Box className="w-4 h-4 text-cyan-400" />
            Load GLB
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="px-4 py-3.5 rounded-lg bg-[#0f172a]/90 hover:bg-slate-800 border border-slate-600 text-slate-100 text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Settings className="w-4 h-4 text-slate-300" />
            Settings
          </button>
        </div>
      </div>

      {/* Bottom flat single-line control hint */}
      <p className="text-xs font-medium text-slate-200/90 tracking-wide drop-shadow-[0_1px_3px_rgba(0,0,0,0.95)]">
        WASD Move/Drive · F Enter/Exit Car · Space Jump/Brake · C Crouch · Z Prone · P Parachute · G Grenade · X Horn · O Settings
      </p>
    </div>
  );
};

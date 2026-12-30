import React, { useEffect, useRef, useState } from 'react';
import { Eye, LogOut, Settings, Volume2 } from 'lucide-react';
import type { ControlLayoutConfig, ControlTransform, DrivingControlId, InputState } from '../game/types';

interface DrivingControlsProps {
  layout: ControlLayoutConfig;
  inputRef: React.MutableRefObject<InputState>;
  steeringWheelDeg: number; // Real 540° lock-to-lock angle from engine (-270..+270)
  speedKmh: number;
  editMode: boolean;
  onMoveControl: (id: DrivingControlId, xPct: number, yPct: number) => void;
  onExitVehicle: () => void;
  onHornPulse: () => void;
  onToggleFPP: () => void;
  onOpenSettings: () => void;
}

const MAX_LOCK_DEG = 270; // 540° total multi-turn steering wheel lock-to-lock

export const DrivingControls: React.FC<DrivingControlsProps> = ({
  layout,
  inputRef,
  steeringWheelDeg,
  speedKmh,
  editMode,
  onMoveControl,
  onExitVehicle,
  onHornPulse,
  onToggleFPP,
  onOpenSettings,
}) => {
  const [wheelAngle, setWheelAngle] = useState(0);
  const [isDraggingWheel, setIsDraggingWheel] = useState(false);
  const [gasActive, setGasActive] = useState(false);
  const [brakeActive, setBrakeActive] = useState(false);
  const [hornActive, setHornActive] = useState(false);

  const wheelAngleRef = useRef(0);
  const wheelPtrRef = useRef<{ id: number; lastAngleRad: number; cx: number; cy: number } | null>(null);
  const returnRafRef = useRef<number>(0);
  const speedRef = useRef(speedKmh);
  const dragEditRef = useRef<{ id: DrivingControlId; ptrId: number } | null>(null);

  speedRef.current = speedKmh;

  // Cancel any auto-center animation on unmount
  useEffect(() => {
    return () => {
      cancelAnimationFrame(returnRafRef.current);
      inputRef.current.steer = 0;
    };
  }, [inputRef]);

  const startSelfCentering = () => {
    cancelAnimationFrame(returnRafRef.current);
    if (!layout.steeringAutoCenter) {
      inputRef.current.steer = wheelAngleRef.current / MAX_LOCK_DEG;
      return;
    }
    let last = performance.now();
    const step = (now: number) => {
      if (wheelPtrRef.current) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      // Realistic speed-dependent caster self-aligning return torque
      const casterStrength = 3.0 + Math.min(8.0, speedRef.current * 0.085);
      const next = wheelAngleRef.current * Math.exp(-casterStrength * dt);
      if (Math.abs(next) < 0.7) {
        wheelAngleRef.current = 0;
        setWheelAngle(0);
        inputRef.current.steer = 0;
        return;
      }
      wheelAngleRef.current = next;
      setWheelAngle(next);
      inputRef.current.steer = next / MAX_LOCK_DEG;
      returnRafRef.current = requestAnimationFrame(step);
    };
    returnRafRef.current = requestAnimationFrame(step);
  };

  const styleFor = (t: ControlTransform): React.CSSProperties => ({
    position: 'fixed',
    left: `${t.xPct}%`,
    top: `${t.yPct}%`,
    transform: `translate(-50%, -50%) scale(${t.scale * layout.globalScale})`,
    opacity: t.opacity * layout.globalOpacity,
    display: t.visible ? 'flex' : 'none',
    touchAction: 'none',
  });

  const handleEditDown = (id: DrivingControlId) => (e: React.PointerEvent) => {
    if (!editMode) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragEditRef.current = { id, ptrId: e.pointerId };
  };

  const handleEditMove = (id: DrivingControlId) => (e: React.PointerEvent) => {
    if (!editMode || dragEditRef.current?.id !== id || dragEditRef.current?.ptrId !== e.pointerId) return;
    e.stopPropagation();
    const xPct = Math.max(4, Math.min(96, (e.clientX / window.innerWidth) * 100));
    const yPct = Math.max(6, Math.min(94, (e.clientY / window.innerHeight) * 100));
    onMoveControl(id, Math.round(xPct * 10) / 10, Math.round(yPct * 10) / 10);
  };

  const handleEditUp = () => {
    dragEditRef.current = null;
  };

  // === Real 540° Multi-Turn Unwrapped Steering Wheel Interaction ===
  const onWheelDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editMode) {
      handleEditDown('steeringWheel')(e);
      return;
    }
    e.stopPropagation();
    cancelAnimationFrame(returnRafRef.current);
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dist = Math.hypot(e.clientX - cx, e.clientY - cy);

    // Center trumpet horn hub tap
    if (dist < rect.width * 0.21) {
      setHornActive(true);
      inputRef.current.horn = true;
      onHornPulse();
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    const startAngleRad = Math.atan2(e.clientY - cy, e.clientX - cx);
    wheelPtrRef.current = { id: e.pointerId, lastAngleRad: startAngleRad, cx, cy };
    setIsDraggingWheel(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onWheelMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editMode) {
      handleEditMove('steeringWheel')(e);
      return;
    }
    const st = wheelPtrRef.current;
    if (!st || st.id !== e.pointerId) return;
    e.stopPropagation();
    const ang = Math.atan2(e.clientY - st.cy, e.clientX - st.cx);
    let deltaDeg = ((ang - st.lastAngleRad) * 180) / Math.PI;
    // Unwrap smoothly across ±180° seam so multi-turn rotation never jumps!
    if (deltaDeg > 180) deltaDeg -= 360;
    if (deltaDeg < -180) deltaDeg += 360;
    st.lastAngleRad = ang;

    const next = Math.max(-MAX_LOCK_DEG, Math.min(MAX_LOCK_DEG, wheelAngleRef.current + deltaDeg));
    wheelAngleRef.current = next;
    setWheelAngle(next);
    inputRef.current.steer = next / MAX_LOCK_DEG;
  };

  const onWheelUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editMode) {
      handleEditUp();
      return;
    }
    if (hornActive) {
      setHornActive(false);
      inputRef.current.horn = false;
    }
    if (wheelPtrRef.current?.id === e.pointerId) {
      wheelPtrRef.current = null;
      setIsDraggingWheel(false);
      startSelfCentering();
    }
  };

  // Visually display live touch wheel OR engine's keyboard-driven 540° wheel angle
  const displayedAngle = isDraggingWheel || Math.abs(wheelAngle) > 0.5 ? wheelAngle : steeringWheelDeg;
  const lockPct = Math.min(1, Math.abs(displayedAngle) / MAX_LOCK_DEG);
  const editClass = editMode ? 'ring-2 ring-dashed ring-cyan-400 rounded-xl cursor-move' : '';

  return (
    <div className="fixed inset-0 pointer-events-none z-20">
      {/* === 1. Real 540° Round Perforated Leather Steering Wheel (Photo 1 Realistic Upgrade) === */}
      <div
        style={styleFor(layout.driving.steeringWheel)}
        className={`pointer-events-auto flex-col items-center justify-center ${editClass}`}
        onPointerDown={onWheelDown}
        onPointerMove={onWheelMove}
        onPointerUp={onWheelUp}
        onPointerCancel={onWheelUp}
      >
        {/* Subtle Steering Angle Readout Badge + Lock Arc above wheel */}
        <div className="mb-1 flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#0b1019]/90 border border-slate-700/80 pointer-events-none select-none">
          <span className="font-mono-num text-[10px] font-bold tracking-wide text-slate-200">
            {displayedAngle > 0 ? `+${Math.round(displayedAngle)}°` : `${Math.round(displayedAngle)}°`}
          </span>
          <div className="w-10 h-1 rounded-full bg-slate-800 overflow-hidden relative">
            <div
              className={`absolute top-0 h-full transition-colors ${lockPct > 0.85 ? 'bg-amber-400' : 'bg-cyan-400'}`}
              style={{
                left: displayedAngle >= 0 ? '50%' : `${50 - lockPct * 50}%`,
                width: `${lockPct * 50}%`,
              }}
            />
          </div>
        </div>

        <div
          className="relative w-[176px] h-[176px] sm:w-[208px] sm:h-[208px] flex items-center justify-center will-change-transform"
          style={{
            transform: `rotate(${displayedAngle}deg)`,
          }}
        >
          <svg viewBox="0 0 240 240" className="w-full h-full drop-shadow-[0_12px_26px_rgba(0,0,0,0.75)]">
            <defs>
              <radialGradient id="swLeatherOuter" cx="42%" cy="32%" r="68%">
                <stop offset="0%" stopColor="#4c5159" />
                <stop offset="48%" stopColor="#202329" />
                <stop offset="88%" stopColor="#0b0d10" />
                <stop offset="100%" stopColor="#050607" />
              </radialGradient>
              <linearGradient id="swRimSheen" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#ffffff" stopOpacity="0.28" />
                <stop offset="35%" stopColor="#94a3b8" stopOpacity="0.06" />
                <stop offset="100%" stopColor="#000000" stopOpacity="0.35" />
              </linearGradient>
              <linearGradient id="swSpokeMetal" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#3c414b" />
                <stop offset="45%" stopColor="#1c1f24" />
                <stop offset="100%" stopColor="#0b0c0f" />
              </linearGradient>
              <radialGradient id="swHubMetal" cx="48%" cy="34%" r="64%">
                <stop offset="0%" stopColor="#31363f" />
                <stop offset="68%" stopColor="#121418" />
                <stop offset="100%" stopColor="#050608" />
              </radialGradient>
              <pattern id="perforatedLeather" width="5.5" height="5.5" patternUnits="userSpaceOnUse">
                <circle cx="2.75" cy="2.75" r="0.95" fill="#040507" fillOpacity="0.72" />
              </pattern>
            </defs>

            {/* Outer Sculpted Round Perforated Leather Rim */}
            <circle cx="120" cy="120" r="95" fill="none" stroke="url(#swLeatherOuter)" strokeWidth="28" />
            <circle cx="120" cy="120" r="95" fill="none" stroke="url(#swRimSheen)" strokeWidth="24" />
            {/* Machined Rim Bevels */}
            <circle cx="120" cy="120" r="108" fill="none" stroke="#64748b" strokeWidth="1.2" opacity="0.4" />
            <circle cx="120" cy="120" r="82" fill="none" stroke="#475569" strokeWidth="1.2" opacity="0.4" />

            {/* Subtle Sport Stitching Ring */}
            <circle
              cx="120"
              cy="120"
              r="87"
              fill="none"
              stroke="#94a3b8"
              strokeOpacity="0.28"
              strokeWidth="1.1"
              strokeDasharray="2.5 5.5"
            />

            {/* Perforated Grip Zones (9 & 3 o'clock thumb contours) */}
            <path
              d="M 28 80 A 95 95 0 0 0 28 160"
              fill="none"
              stroke="url(#perforatedLeather)"
              strokeWidth="23"
              strokeLinecap="round"
            />
            <path
              d="M 212 80 A 95 95 0 0 1 212 160"
              fill="none"
              stroke="url(#perforatedLeather)"
              strokeWidth="23"
              strokeLinecap="round"
            />

            {/* 12-o'clock Motorsport Center Marker Stripe (clearly shows 540° multi-turn rotations!) */}
            <rect x="114.5" y="12" width="11" height="26" rx="2.5" fill="#f59e0b" stroke="#0f172a" strokeWidth="1.2" />
            <rect x="117.5" y="14" width="5" height="22" rx="1" fill="#ef4444" opacity="0.85" />

            {/* Thumb Rests */}
            <path d="M 38 92 Q 52 100 42 114" fill="none" stroke="#0d0f12" strokeWidth="5" strokeLinecap="round" opacity="0.7" />
            <path d="M 202 92 Q 188 100 198 114" fill="none" stroke="#0d0f12" strokeWidth="5" strokeLinecap="round" opacity="0.7" />

            {/* Left & Right Sculpted Aluminum Spokes */}
            <polygon points="33,103 91,100 91,140 33,137" fill="url(#swSpokeMetal)" stroke="#475569" strokeWidth="1.2" />
            <polygon points="207,103 149,100 149,140 207,137" fill="url(#swSpokeMetal)" stroke="#475569" strokeWidth="1.2" />
            {/* Spoke Brushed Trim Lines */}
            <line x1="42" y1="108" x2="86" y2="106" stroke="#94a3b8" strokeOpacity="0.22" strokeWidth="1.2" />
            <line x1="154" y1="106" x2="198" y2="108" stroke="#94a3b8" strokeOpacity="0.22" strokeWidth="1.2" />

            {/* Split Bottom Racing Spoke */}
            <path
              d="M 95 146 L 82 204 L 158 204 L 145 146 Z M 108 158 L 101 194 L 139 194 L 132 158 Z"
              fill="url(#swSpokeMetal)"
              fillRule="evenodd"
              stroke="#475569"
              strokeWidth="1.2"
            />

            {/* Center Machined Bolted Hub Ring */}
            <circle cx="120" cy="120" r="37" fill="#0d0f13" stroke="#64748b" strokeWidth="1.6" />
            {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
              const rad = (deg * Math.PI) / 180;
              return (
                <circle
                  key={deg}
                  cx={120 + Math.cos(rad) * 30.5}
                  cy={120 + Math.sin(rad) * 30.5}
                  r="2.2"
                  fill="#94a3b8"
                  stroke="#090a0c"
                  strokeWidth="0.7"
                />
              );
            })}

            {/* Center Trumpet Horn Hub Button */}
            <circle
              cx="120"
              cy="120"
              r="24.5"
              fill={hornActive ? '#1e3a5f' : 'url(#swHubMetal)'}
              stroke={hornActive ? '#38bdf8' : '#475569'}
              strokeWidth="1.8"
            />
            <g transform="translate(107, 111) scale(0.95)" fill="none" stroke="#f8fafc" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 10h5l8-5v13l-8-5H2z" fill="#f8fafc" />
              <path d="M19 8a4 4 0 0 1 0 7" />
              <path d="M22 5.5a8 8 0 0 1 0 12" />
            </g>
          </svg>
        </div>
        {editMode && <span className="absolute -top-5 text-[10px] font-semibold text-cyan-300 bg-slate-950/90 px-1.5 rounded">Wheel 540°</span>}
      </div>

      {/* === 2. PHOTO 1: Brushed Aluminum BRAKE Pedal === */}
      <div
        style={styleFor(layout.driving.brakePedal)}
        className={`pointer-events-auto flex-col items-center ${editClass}`}
        onPointerDown={(e) => {
          if (editMode) return handleEditDown('brakePedal')(e);
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          setBrakeActive(true);
          inputRef.current.brake = 1;
        }}
        onPointerMove={handleEditMove('brakePedal')}
        onPointerUp={(e) => {
          if (editMode) return handleEditUp();
          e.stopPropagation();
          setBrakeActive(false);
          inputRef.current.brake = 0;
        }}
        onPointerCancel={() => {
          setBrakeActive(false);
          inputRef.current.brake = 0;
        }}
      >
        <div
          className="relative w-[72px] h-[136px] sm:w-[82px] sm:h-[156px] rounded-xl p-1.5 transition-transform duration-100"
          style={{
            background: '#181a1f',
            border: '2px solid #2d3138',
            boxShadow: '0 8px 18px rgba(0,0,0,0.72), inset 0 2px 4px rgba(0,0,0,0.8)',
            transform: brakeActive ? 'translateY(3px) scale(0.96)' : 'translateY(0) scale(1)',
          }}
        >
          <div
            className="w-full h-full rounded-lg flex flex-col items-center justify-between py-2.5 px-2 relative overflow-hidden"
            style={{
              background: 'linear-gradient(100deg, #9ca3af 0%, #f3f4f6 38%, #d1d5db 62%, #6b7280 100%)',
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.85), inset 0 -2px 6px rgba(0,0,0,0.45)',
            }}
          >
            <div className={`w-9 h-1.5 rounded-full transition-colors ${brakeActive ? 'bg-red-500 shadow-[0_0_8px_#ef4444]' : 'bg-slate-600'}`} />
            <span className="absolute top-2 left-2 w-2 h-2 rounded-full bg-slate-600 border border-slate-300" />
            <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-slate-600 border border-slate-300" />
            <span className="absolute bottom-7 left-2 w-2 h-2 rounded-full bg-slate-600 border border-slate-300" />
            <span className="absolute bottom-7 right-2 w-2 h-2 rounded-full bg-slate-600 border border-slate-300" />

            <div className="w-full flex flex-col gap-2 mt-1">
              <div className="h-1.5 w-4/5 mx-auto rounded-full bg-[#1a1d22]" />
              <div className="h-1.5 w-4/5 mx-auto rounded-full bg-[#1a1d22]" />
              <span className="font-display text-[11px] font-bold tracking-[0.14em] text-slate-800 text-center">BRAKE</span>
              <div className="h-1.5 w-4/5 mx-auto rounded-full bg-[#1a1d22]" />
              <div className="h-1.5 w-4/5 mx-auto rounded-full bg-[#1a1d22]" />
            </div>
            <div className="w-full h-4 rounded-sm bg-[#16181c] border border-slate-700" />
          </div>
        </div>
        {editMode && <span className="absolute -top-5 text-[10px] font-semibold text-cyan-300 bg-slate-950/90 px-1.5 rounded">Brake</span>}
      </div>

      {/* === 3. PHOTO 1: Brushed Aluminum GAS Pedal === */}
      <div
        style={styleFor(layout.driving.gasPedal)}
        className={`pointer-events-auto flex-col items-center ${editClass}`}
        onPointerDown={(e) => {
          if (editMode) return handleEditDown('gasPedal')(e);
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          setGasActive(true);
          inputRef.current.gas = 1;
        }}
        onPointerMove={handleEditMove('gasPedal')}
        onPointerUp={(e) => {
          if (editMode) return handleEditUp();
          e.stopPropagation();
          setGasActive(false);
          inputRef.current.gas = 0;
        }}
        onPointerCancel={() => {
          setGasActive(false);
          inputRef.current.gas = 0;
        }}
      >
        <div
          className="relative w-[76px] h-[152px] sm:w-[86px] sm:h-[172px] rounded-xl p-1.5 transition-transform duration-100"
          style={{
            background: '#181a1f',
            border: '2px solid #2d3138',
            boxShadow: '0 8px 18px rgba(0,0,0,0.72), inset 0 2px 4px rgba(0,0,0,0.8)',
            transform: gasActive ? 'translateY(3px) scale(0.96)' : 'translateY(0) scale(1)',
          }}
        >
          <div
            className="w-full h-full rounded-lg flex flex-col items-center justify-between py-2.5 px-2 relative overflow-hidden"
            style={{
              background: 'linear-gradient(100deg, #9ca3af 0%, #f3f4f6 38%, #d1d5db 62%, #6b7280 100%)',
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.85), inset 0 -2px 6px rgba(0,0,0,0.45)',
            }}
          >
            <div className={`w-9 h-1.5 rounded-full transition-colors ${gasActive ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-slate-600'}`} />
            <span className="absolute top-2 left-2 w-2 h-2 rounded-full bg-slate-600 border border-slate-300" />
            <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-slate-600 border border-slate-300" />
            <span className="absolute bottom-7 left-2 w-2 h-2 rounded-full bg-slate-600 border border-slate-300" />
            <span className="absolute bottom-7 right-2 w-2 h-2 rounded-full bg-slate-600 border border-slate-300" />

            <div className="w-full flex flex-col gap-2.5 mt-1">
              <div className="h-1.5 w-4/5 mx-auto rounded-full bg-[#1a1d22]" />
              <div className="h-1.5 w-4/5 mx-auto rounded-full bg-[#1a1d22]" />
              <span className="font-display text-[12px] font-bold tracking-[0.18em] text-slate-800 text-center">GAS</span>
              <div className="h-1.5 w-4/5 mx-auto rounded-full bg-[#1a1d22]" />
              <div className="h-1.5 w-4/5 mx-auto rounded-full bg-[#1a1d22]" />
            </div>
            <div className="w-full h-4 rounded-sm bg-[#16181c] border border-slate-700" />
          </div>
        </div>
        {editMode && <span className="absolute -top-5 text-[10px] font-semibold text-cyan-300 bg-slate-950/90 px-1.5 rounded">Gas</span>}
      </div>

      {/* === Utility Actions (Exit Vehicle, Horn, FPP, Settings) === */}
      <button
        type="button"
        style={styleFor(layout.driving.exitVehicle)}
        onPointerDown={(e) => (editMode ? handleEditDown('exitVehicle')(e) : onExitVehicle())}
        onPointerMove={handleEditMove('exitVehicle')}
        onPointerUp={handleEditUp}
        className={`pointer-events-auto w-11 h-11 rounded-full btn-neon-cyan items-center justify-center flex-col ${editClass}`}
        aria-label="Exit Vehicle"
      >
        <LogOut className="w-4 h-4" />
      </button>

      <button
        type="button"
        style={styleFor(layout.driving.hornBadge)}
        onPointerDown={(e) => {
          if (editMode) return handleEditDown('hornBadge')(e);
          e.stopPropagation();
          inputRef.current.horn = true;
          onHornPulse();
        }}
        onPointerMove={handleEditMove('hornBadge')}
        onPointerUp={() => {
          if (editMode) return handleEditUp();
          inputRef.current.horn = false;
        }}
        className={`pointer-events-auto w-10 h-10 rounded-full btn-neon-cyan items-center justify-center ${editClass}`}
        aria-label="Horn"
      >
        <Volume2 className="w-4 h-4" />
      </button>

      <button
        type="button"
        style={styleFor(layout.driving.fpp)}
        onPointerDown={(e) => (editMode ? handleEditDown('fpp')(e) : onToggleFPP())}
        onPointerMove={handleEditMove('fpp')}
        onPointerUp={handleEditUp}
        className={`pointer-events-auto w-10 h-10 rounded-full btn-neon-cyan items-center justify-center text-[11px] font-bold ${editClass}`}
        aria-label="Toggle Camera"
      >
        <Eye className="w-4 h-4" />
      </button>

      <button
        type="button"
        style={styleFor(layout.driving.settings)}
        onPointerDown={(e) => (editMode ? handleEditDown('settings')(e) : onOpenSettings())}
        onPointerMove={handleEditMove('settings')}
        onPointerUp={handleEditUp}
        className={`pointer-events-auto w-10 h-10 rounded-full btn-neon-cyan items-center justify-center ${editClass}`}
        aria-label="Settings"
      >
        <Settings className="w-4 h-4" />
      </button>
    </div>
  );
};

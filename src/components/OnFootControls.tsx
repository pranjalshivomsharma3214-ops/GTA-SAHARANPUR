import React, { useRef, useState } from 'react';
import {
  Backpack,
  Car,
  Crosshair,
  DoorOpen,
  Eye,
  HeartPulse,
  LogOut,
  Mic,
  Package,
  Plane,
  RotateCcw,
  Settings,
  ShoppingCart,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { ControlLayoutConfig, ControlTransform, HUDSnapshot, InputState, OnFootControlId } from '../game/types';

interface OnFootControlsProps {
  layout: ControlLayoutConfig;
  hud: HUDSnapshot;
  muted: boolean;
  editMode: boolean;
  inputRef: React.MutableRefObject<InputState>;
  onMoveControl: (id: OnFootControlId, xPct: number, yPct: number) => void;
  onToggleFPP: () => void;
  onOpenGLB: () => void;
  onMedkit: () => void;
  onGrenade: () => void;
  onReload: () => void;
  onCrouch: () => void;
  onProne: () => void;
  onJump: () => void;
  onCancel: () => void;
  onCarry: () => void;
  onParachute: () => void;
  onOpenDoor: () => void;
  onOpenShop: () => void;
  onEnterVehicle: () => void;
  onMic: () => void;
  onToggleMute: () => void;
  onOpenSettings: () => void;
}

export const OnFootControls: React.FC<OnFootControlsProps> = ({
  layout,
  hud,
  muted,
  editMode,
  inputRef,
  onMoveControl,
  onToggleFPP,
  onOpenGLB,
  onMedkit,
  onGrenade,
  onReload,
  onCrouch,
  onProne,
  onJump,
  onCancel,
  onCarry,
  onParachute,
  onOpenDoor,
  onOpenShop,
  onEnterVehicle,
  onMic,
  onToggleMute,
  onOpenSettings,
}) => {
  const [knob, setKnob] = useState({ x: 0, y: 0, sprint: false });
  const joyRef = useRef<{ id: number; cx: number; cy: number; maxR: number } | null>(null);
  const eyeRef = useRef<{ id: number; lx: number; ly: number } | null>(null);
  const dragEditRef = useRef<{ id: OnFootControlId; ptrId: number } | null>(null);

  const styleFor = (t: ControlTransform): React.CSSProperties => ({
    position: 'fixed',
    left: `${t.xPct}%`,
    top: `${t.yPct}%`,
    transform: `translate(-50%, -50%) scale(${t.scale * layout.globalScale})`,
    opacity: t.opacity * layout.globalOpacity,
    display: t.visible ? 'flex' : 'none',
    touchAction: 'none',
  });

  const editClass = editMode ? 'ring-2 ring-dashed ring-amber-400 rounded-full cursor-move' : '';

  const startEdit = (id: OnFootControlId) => (e: React.PointerEvent) => {
    if (!editMode) return false;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragEditRef.current = { id, ptrId: e.pointerId };
    return true;
  };

  const moveEdit = (id: OnFootControlId) => (e: React.PointerEvent) => {
    if (!editMode || dragEditRef.current?.id !== id || dragEditRef.current?.ptrId !== e.pointerId) return;
    e.stopPropagation();
    const xPct = Math.max(4, Math.min(96, (e.clientX / window.innerWidth) * 100));
    const yPct = Math.max(6, Math.min(94, (e.clientY / window.innerHeight) * 100));
    onMoveControl(id, Math.round(xPct * 10) / 10, Math.round(yPct * 10) / 10);
  };

  const endEdit = () => {
    dragEditRef.current = null;
  };

  // === Photo 2: Glowing Cyan Joystick with Sprint lock ring ===
  const onJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (startEdit('joystick')(e)) return;
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    joyRef.current = { id: e.pointerId, cx, cy, maxR: rect.width * 0.42 };
    e.currentTarget.setPointerCapture(e.pointerId);
    updateJoy(e.clientX, e.clientY);
  };

  const updateJoy = (px: number, py: number) => {
    const st = joyRef.current;
    if (!st) return;
    const dx = px - st.cx;
    const dy = py - st.cy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, st.maxR);
    const ang = Math.atan2(dy, dx);
    const kx = Math.cos(ang) * clamped;
    const ky = Math.sin(ang) * clamped;
    const normX = kx / st.maxR;
    const normY = -ky / st.maxR;
    const isSprint = normY > 0.82 && Math.abs(normX) < 0.55;
    setKnob({ x: kx, y: ky, sprint: isSprint });
    inputRef.current.moveX = normX;
    inputRef.current.moveY = normY;
    inputRef.current.sprint = isSprint;
  };

  const onJoyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editMode) return moveEdit('joystick')(e);
    if (joyRef.current?.id !== e.pointerId) return;
    e.stopPropagation();
    updateJoy(e.clientX, e.clientY);
  };

  const onJoyUp = () => {
    if (editMode) return endEdit();
    joyRef.current = null;
    setKnob({ x: 0, y: 0, sprint: false });
    inputRef.current.moveX = 0;
    inputRef.current.moveY = 0;
    inputRef.current.sprint = false;
  };

  const renderCircleBtn = (
    id: OnFootControlId,
    label: string,
    icon: React.ReactNode,
    onAction: () => void,
    sizeClass = 'w-12 h-12',
    active = false,
    badge?: number | string,
  ) => (
    <button
      key={id}
      type="button"
      style={styleFor(layout.onFoot[id])}
      data-active={active ? 'true' : 'false'}
      onPointerDown={(e) => {
        if (startEdit(id)(e)) return;
        e.stopPropagation();
        onAction();
      }}
      onPointerMove={moveEdit(id)}
      onPointerUp={endEdit}
      className={`pointer-events-auto ${sizeClass} rounded-full btn-neon-cyan items-center justify-center relative ${editClass}`}
      aria-label={label}
    >
      {icon}
      {badge !== undefined && (
        <span className="absolute -bottom-1 -right-1 text-[10px] font-mono-num font-bold bg-[#071624] text-cyan-200 border border-cyan-400 rounded-full px-1 leading-tight">
          {badge}
        </span>
      )}
    </button>
  );

  const renderRectBtn = (
    id: OnFootControlId,
    label: string,
    icon: React.ReactNode,
    onAction: () => void,
    highlight = false,
  ) => (
    <button
      key={id}
      type="button"
      style={styleFor(layout.onFoot[id])}
      onPointerDown={(e) => {
        if (startEdit(id)(e)) return;
        e.stopPropagation();
        onAction();
      }}
      onPointerMove={moveEdit(id)}
      onPointerUp={endEdit}
      className={`pointer-events-auto h-10 px-3 rounded-lg btn-neon-rect items-center gap-1.5 text-[11px] font-semibold tracking-wide whitespace-nowrap ${
        highlight ? 'border-amber-400 text-amber-200 shadow-[0_0_12px_rgba(251,191,36,0.5)]' : ''
      } ${editClass}`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );

  return (
    <div className="fixed inset-0 pointer-events-none z-20">
      {/* === 1. PHOTO 2: Circular Glowing Cyan Joystick + Sprint Lock Ring === */}
      <div
        style={styleFor(layout.onFoot.joystick)}
        className={`pointer-events-auto items-center justify-center ${editClass}`}
        onPointerDown={onJoyDown}
        onPointerMove={onJoyMove}
        onPointerUp={onJoyUp}
        onPointerCancel={onJoyUp}
      >
        <div className="relative w-[138px] h-[138px] rounded-full border-2 border-cyan-400/75 bg-[#061523]/70 flex items-center justify-center shadow-[0_0_16px_rgba(34,211,238,0.28)]">
          {/* Inner ring */}
          <div className="absolute inset-4 rounded-full border border-cyan-300/40" />
          {/* Sprint indicator arrow on top */}
          <span className={`absolute -top-5 text-[10px] font-semibold tracking-wider uppercase ${knob.sprint ? 'text-amber-300' : 'text-cyan-200/80'}`}>
            Sprint
          </span>
          {/* 4-direction chevrons */}
          <span className="absolute top-1.5 text-cyan-200 text-[10px] leading-none">▲</span>
          <span className="absolute bottom-1.5 text-cyan-200 text-[10px] leading-none">▼</span>
          <span className="absolute left-2 text-cyan-200 text-[10px] leading-none">◄</span>
          <span className="absolute right-2 text-cyan-200 text-[10px] leading-none">►</span>
          {/* Movable thumbstick */}
          <div
            className="w-14 h-14 rounded-full border-2 border-cyan-200 shadow-[0_0_14px_rgba(56,189,248,0.55)]"
            style={{
              background: 'radial-gradient(circle at 38% 35%, #38bdf8 0%, #0e7490 55%, #082f49 100%)',
              transform: `translate(${knob.x}px, ${knob.y}px)`,
            }}
          />
        </div>
      </div>

      {/* === 2. PHOTO 2: Left Utility Controls === */}
      {renderCircleBtn('fpp', 'FPP', <span className="font-display text-[11px] font-bold tracking-wider">FPP</span>, onToggleFPP, 'w-11 h-11', hud.cameraMode === 'fpp')}
      {renderCircleBtn('backpack', 'Backpack / Models', <Backpack className="w-5 h-5" />, onOpenGLB, 'w-11 h-11')}
      {renderCircleBtn('medkit', 'Medkit', <HeartPulse className="w-5 h-5 text-emerald-300" />, onMedkit, 'w-12 h-12', false, hud.medkits)}
      {renderCircleBtn('grenade', 'Grenade', <Package className="w-5 h-5 text-amber-300" />, onGrenade, 'w-12 h-12', false, hud.grenades)}

      {/* === 3. PHOTO 2: Center Action Cluster (Open, Shop, Get In, Drive, Carry, Parachute, Exit) === */}
      {renderRectBtn('open', 'Open', <DoorOpen className="w-3.5 h-3.5" />, onOpenDoor, hud.nearDoor)}
      {renderRectBtn('shop', 'Shop', <ShoppingCart className="w-3.5 h-3.5" />, onOpenShop, hud.nearShop)}
      {renderRectBtn('getIn', 'Get In', <Car className="w-3.5 h-3.5" />, onEnterVehicle, hud.nearVehicle)}
      {renderRectBtn('drive', 'Drive', <Car className="w-3.5 h-3.5 text-amber-300" />, onEnterVehicle, hud.nearVehicle)}

      {renderCircleBtn('carry', 'Carry', <span className="font-display text-[9px] font-bold leading-none">CARRY</span>, onCarry, 'w-11 h-11', hud.carrying)}
      {renderCircleBtn('parachute', 'Parachute', <Plane className="w-5 h-5" />, onParachute, 'w-12 h-12', hud.parachuting)}
      {renderCircleBtn('exitVehicle', 'Exit Vehicle', <LogOut className="w-4 h-4" />, onEnterVehicle, 'w-10 h-10')}

      {/* Eye Free-Look draggable button */}
      <button
        type="button"
        style={styleFor(layout.onFoot.eye)}
        onPointerDown={(e) => {
          if (startEdit('eye')(e)) return;
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          eyeRef.current = { id: e.pointerId, lx: e.clientX, ly: e.clientY };
          inputRef.current.freeLook = true;
        }}
        onPointerMove={(e) => {
          if (editMode) return moveEdit('eye')(e);
          const st = eyeRef.current;
          if (!st || st.id !== e.pointerId) return;
          e.stopPropagation();
          inputRef.current.lookDeltaX += e.clientX - st.lx;
          inputRef.current.lookDeltaY += e.clientY - st.ly;
          st.lx = e.clientX;
          st.ly = e.clientY;
        }}
        onPointerUp={() => {
          if (editMode) return endEdit();
          eyeRef.current = null;
          inputRef.current.freeLook = false;
        }}
        className={`pointer-events-auto w-10 h-10 rounded-full btn-neon-cyan items-center justify-center ${editClass}`}
        aria-label="Free Look"
      >
        <Eye className="w-4 h-4" />
      </button>

      {/* Cancel button */}
      {renderCircleBtn('cancel', 'Cancel', <X className="w-4 h-4" />, onCancel, 'w-10 h-10')}

      {/* === 4. PHOTO 2: Right Combat Cluster (Aim Scope + Gold Crossed Bullets Fire + Jump/Crouch/Prone/Reload) === */}
      {/* Large Aim / Scope Crosshair */}
      <button
        type="button"
        style={styleFor(layout.onFoot.aim)}
        data-active={hud.aiming ? 'true' : 'false'}
        onPointerDown={(e) => {
          if (startEdit('aim')(e)) return;
          e.stopPropagation();
          inputRef.current.aiming = !inputRef.current.aiming;
        }}
        onPointerMove={moveEdit('aim')}
        onPointerUp={endEdit}
        className={`pointer-events-auto w-[72px] h-[72px] rounded-full btn-neon-cyan items-center justify-center ${editClass}`}
        aria-label="Aim Scope"
      >
        <Crosshair className="w-10 h-10 stroke-[2.2]" />
      </button>

      {/* Large Crossed Gold Bullets FIRE Button (Signature Photo 2 Icon!) */}
      <button
        type="button"
        style={styleFor(layout.onFoot.fire)}
        onPointerDown={(e) => {
          if (startEdit('fire')(e)) return;
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          inputRef.current.firing = true;
        }}
        onPointerMove={moveEdit('fire')}
        onPointerUp={() => {
          if (editMode) return endEdit();
          inputRef.current.firing = false;
        }}
        onPointerCancel={() => {
          inputRef.current.firing = false;
        }}
        className={`pointer-events-auto w-[84px] h-[84px] rounded-full btn-fire-gold items-center justify-center ${editClass}`}
        aria-label="Fire"
      >
        <svg viewBox="0 0 64 64" className="w-14 h-14">
          <defs>
            <linearGradient id="bulletGold" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#92400e" />
              <stop offset="45%" stopColor="#fde047" />
              <stop offset="100%" stopColor="#b45309" />
            </linearGradient>
          </defs>
          <circle cx="32" cy="32" r="28" fill="none" stroke="#94a3b8" strokeWidth="1.2" opacity="0.55" />
          {/* Crossed Bullet 1 */}
          <g transform="translate(32,32) rotate(-42)">
            <rect x="-5" y="-12" width="10" height="24" rx="1.5" fill="url(#bulletGold)" />
            <path d="M-5 -12 Q0 -25 5 -12 Z" fill="#f59e0b" />
            <rect x="-6" y="12" width="12" height="3.5" rx="1" fill="#78350f" />
          </g>
          {/* Crossed Bullet 2 */}
          <g transform="translate(32,32) rotate(42)">
            <rect x="-5" y="-12" width="10" height="24" rx="1.5" fill="url(#bulletGold)" />
            <path d="M-5 -12 Q0 -25 5 -12 Z" fill="#fbbf24" />
            <rect x="-6" y="12" width="12" height="3.5" rx="1" fill="#78350f" />
          </g>
        </svg>
      </button>

      {renderCircleBtn(
        'jump',
        'Jump',
        <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="14" cy="5" r="2" fill="currentColor" />
          <path d="M8 10l4-2 4 3 3-1" />
          <path d="M12 8l-2 6-4 3" />
          <path d="M10 14l4 2 2 5" />
        </svg>,
        onJump,
        'w-14 h-14',
        hud.airborne,
      )}

      {renderCircleBtn(
        'crouch',
        'Crouch',
        <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="13" cy="6" r="2" fill="currentColor" />
          <path d="M12 9l-3 5h6l-1 5" />
          <path d="M11 10l5 2" />
        </svg>,
        onCrouch,
        'w-13 h-13',
        hud.crouching,
      )}

      {renderCircleBtn(
        'prone',
        'Prone',
        <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <circle cx="18" cy="11" r="2" fill="currentColor" />
          <path d="M4 15h12l3-2" />
        </svg>,
        onProne,
        'w-12 h-12',
        hud.prone,
      )}

      {renderCircleBtn('reload', 'Reload', <RotateCcw className="w-5 h-5" />, onReload, 'w-12 h-12', hud.reloading, hud.ammo)}

      {/* === 5. PHOTO 2: Top-right Utility Icons (Mic, Speaker, Settings) === */}
      {renderCircleBtn('mic', 'Radio Emote', <Mic className="w-4 h-4" />, onMic, 'w-10 h-10')}
      {renderCircleBtn('speaker', 'Audio Mute', muted ? <VolumeX className="w-4 h-4 text-rose-300" /> : <Volume2 className="w-4 h-4" />, onToggleMute, 'w-10 h-10')}
      {renderCircleBtn('settings', 'Settings', <Settings className="w-5 h-5" />, onOpenSettings, 'w-11 h-11')}
    </div>
  );
};

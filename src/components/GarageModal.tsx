import React, { useRef, useState } from 'react';
import { Bike, Bus, Car, Check, RotateCcw, Truck, Upload, X } from 'lucide-react';
import type { LoadedModelInfo, VehicleCategory, VehicleKind } from '../game/types';

interface GarageModalProps {
  open: boolean;
  selectedKind: VehicleKind;
  fleetModels: Record<VehicleCategory, LoadedModelInfo>;
  onClose: () => void;
  onSelectVehicle: (kind: VehicleKind) => void;
  onUploadModel: (category: VehicleCategory, file: File) => Promise<string>;
  onResetModel: (category: VehicleCategory) => void;
}

interface FleetEntry {
  kind: VehicleKind;
  name: string;
  speedLabel: string;
  handlingLabel: string;
  wheelsLabel: string;
  accent: string;
}

const FLEET_CATALOG: Record<VehicleCategory, FleetEntry[]> = {
  car: [
    { kind: 'suv', name: 'UP-11 Scorpio Beast', speedLabel: '120 km/h', handlingLabel: 'Balanced 4WD', wheelsLabel: '4 Wheels', accent: 'bg-red-600' },
    { kind: 'sports', name: 'Candy Red Supercar V10', speedLabel: '158 km/h', handlingLabel: 'Drift Tuned', wheelsLabel: '4 Wheels', accent: 'bg-red-500' },
    { kind: 'sedan', name: 'Stealth Black Hypercar', speedLabel: '148 km/h', handlingLabel: 'Track Aero', wheelsLabel: '4 Wheels', accent: 'bg-slate-600' },
    { kind: 'police', name: 'UP Police Interceptor', speedLabel: '134 km/h', handlingLabel: 'Pursuit AWD', wheelsLabel: '4 Wheels + Siren', accent: 'bg-blue-600' },
  ],
  bike: [
    { kind: 'bike', name: 'Royal Enfield Bullet 350', speedLabel: '172 km/h', handlingLabel: 'Dynamic Lean', wheelsLabel: '2 Wheels', accent: 'bg-amber-500' },
  ],
  auto: [
    { kind: 'auto', name: 'UP-11 Bajaj RE Auto', speedLabel: '86 km/h', handlingLabel: 'Tight Turn', wheelsLabel: '3 Wheels', accent: 'bg-emerald-600' },
  ],
  bus: [
    { kind: 'bus', name: 'UP Roadways Express Bus', speedLabel: '94 km/h', handlingLabel: 'Heavy Coach', wheelsLabel: '6 Wheels', accent: 'bg-orange-700' },
  ],
};

const TABS: Array<{ id: VehicleCategory; label: string; icon: React.ReactNode }> = [
  { id: 'car', label: 'Cars', icon: <Car className="w-4 h-4" /> },
  { id: 'bike', label: 'Bike', icon: <Bike className="w-4 h-4" /> },
  { id: 'auto', label: 'Auto', icon: <Truck className="w-4 h-4" /> },
  { id: 'bus', label: 'Bus', icon: <Bus className="w-4 h-4" /> },
];

export const GarageModal: React.FC<GarageModalProps> = ({
  open,
  selectedKind,
  fleetModels,
  onClose,
  onSelectVehicle,
  onUploadModel,
  onResetModel,
}) => {
  const [tab, setTab] = useState<VehicleCategory>('car');
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const modelInfo = fleetModels[tab];
  const entries = FLEET_CATALOG[tab];

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setStatus(`Auto-rigging wheels for ${file.name}...`);
    try {
      const msg = await onUploadModel(tab, file);
      setStatus(`Ready: ${msg}`);
    } catch (err) {
      setStatus(`Error: ${err instanceof Error ? err.message : 'Failed to load model'}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl bg-[#0d131e] border border-slate-700/90 shadow-2xl overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#090e16] border-b border-slate-800">
          <div>
            <h2 className="font-display text-lg font-bold tracking-wide text-amber-400">
              UP-11 GARAGE &amp; FLEET
            </h2>
            <p className="text-[11px] text-slate-400">
              Choose your ride or upload custom .FBX / .GLB models with automatic wheel rotation
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center bg-slate-800 hover:bg-slate-700 cursor-pointer"
            aria-label="Close Garage"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Category Tabs */}
        <div className="grid grid-cols-4 border-b border-slate-800 bg-[#0b1019]">
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setStatus(null);
                }}
                className={`flex items-center justify-center gap-2 py-3 text-xs font-bold uppercase tracking-wider border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-amber-400 text-amber-300 bg-amber-500/10'
                    : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-slate-800/40'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 sre-scroll">
          {/* Vehicles List */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {entries.map((entry) => {
              const isEquipped = selectedKind === entry.kind;
              return (
                <div
                  key={entry.kind}
                  className={`p-3.5 rounded-xl border transition-colors ${
                    isEquipped
                      ? 'bg-amber-500/10 border-amber-400/80'
                      : 'bg-[#121a28] border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className={`w-2.5 h-8 rounded-sm ${entry.accent}`} />
                      <div>
                        <h3 className="text-sm font-bold text-white leading-tight">{entry.name}</h3>
                        <p className="text-[11px] text-slate-400 mt-0.5">{entry.handlingLabel}</p>
                      </div>
                    </div>
                    {isEquipped && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-bold uppercase">
                        <Check className="w-3 h-3" /> Active
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-300 font-mono-num mt-3 pt-2.5 border-t border-slate-800/80">
                    <span>{entry.speedLabel}</span>
                    <span>{entry.wheelsLabel}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectVehicle(entry.kind)}
                    className={`mt-3 w-full py-2 rounded-lg text-xs font-bold uppercase tracking-wide cursor-pointer transition-colors ${
                      isEquipped
                        ? 'bg-slate-800 text-amber-300 border border-amber-400/40'
                        : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                    }`}
                  >
                    {isEquipped ? 'Equipped on Podium' : 'Equip in Lobby'}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Per-Category Custom .FBX / .GLB Upload Slot */}
          <div className="rounded-xl bg-[#0a0f18] border border-slate-800 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-sky-300">
                  Custom {tab.toUpperCase()} 3D Model (.FBX / .GLB / .GLTF)
                </h4>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Saved automatically — never removed on reload (click Reset to delete)
                </p>
              </div>
              {modelInfo.isCustom && (
                <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold uppercase">
                  Saved Permanently
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-[#121a28] rounded-lg px-3 py-2 border border-slate-800">
              <span className="font-semibold text-white truncate max-w-[260px]">{modelInfo.name}</span>
              <span className="font-mono-num text-[11px] text-slate-400">
                {modelInfo.triangles > 0 ? `${modelInfo.triangles.toLocaleString()} tris` : 'Built-in'}
                {typeof modelInfo.wheelCount === 'number' ? ` · ${modelInfo.wheelCount} wheels` : ''}
              </span>
            </div>

            <input
              ref={fileRef}
              type="file"
              accept=".glb,.gltf,.fbx"
              className="hidden"
              onChange={handleFileChange}
            />

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => fileRef.current?.click()}
                className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-bold text-xs cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                {busy ? 'Loading & Auto-Rigging...' : `Upload ${tab.toUpperCase()} (.FBX / .GLB)`}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  onResetModel(tab);
                  setStatus(`Restored default ${tab.toUpperCase()} model.`);
                }}
                className="inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            </div>

            {status && (
              <p className="text-[11px] text-amber-300 font-medium pt-0.5">{status}</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

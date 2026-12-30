import React, { useRef, useState } from 'react';
import { Check, Map as MapIcon, RotateCcw, Trash2, Upload, X } from 'lucide-react';
import type { CustomMapSlotId, MapSlotInfo } from '../game/types';

interface CityMapsModalProps {
  open: boolean;
  activeSlot: 0 | CustomMapSlotId;
  slots: MapSlotInfo[];
  onClose: () => void;
  onActivateSlot: (slot: 0 | CustomMapSlotId) => Promise<void>;
  onUploadMap: (slot: CustomMapSlotId, file: File) => Promise<string>;
  onDeleteSlot: (slot: CustomMapSlotId) => void;
  onChangeScale: (slot: CustomMapSlotId, scale: number) => Promise<void>;
}

const DEFAULT_SLOTS: MapSlotInfo[] = ([1, 2, 3, 4] as CustomMapSlotId[]).map((slot) => ({
  slot,
  label: `Map Slot ${slot}`,
  fileName: 'Empty Slot',
  isLoaded: false,
  triangles: 0,
  groundMeshCount: 0,
  colliderCount: 0,
  scaleMultiplier: 1.0,
  radiusM: 0,
}));

export const CityMapsModal: React.FC<CityMapsModalProps> = ({
  open,
  activeSlot,
  slots,
  onClose,
  onActivateSlot,
  onUploadMap,
  onDeleteSlot,
  onChangeScale,
}) => {
  const [status, setStatus] = useState<string | null>(null);
  const [busySlot, setBusySlot] = useState<CustomMapSlotId | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pendingSlotRef = useRef<CustomMapSlotId>(1);

  if (!open) return null;

  const list = slots.length === 4 ? slots : DEFAULT_SLOTS;

  const triggerUpload = (slot: CustomMapSlotId) => {
    pendingSlotRef.current = slot;
    fileRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const slot = pendingSlotRef.current;
    setBusySlot(slot);
    setStatus(`Loading ${file.name} into Map Slot ${slot} & building road/building collisions...`);
    try {
      const msg = await onUploadMap(slot, file);
      setStatus(`Saved Permanently: ${msg}`);
    } catch (err) {
      setStatus(`Error: ${err instanceof Error ? err.message : 'Failed to parse map model'}`);
    } finally {
      setBusySlot(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-xl bg-[#0d131e] border border-slate-700/90 shadow-2xl overflow-hidden text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#090e16] border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <MapIcon className="w-5 h-5 text-cyan-400" />
            <div>
              <h2 className="font-display text-lg font-bold tracking-wide text-cyan-300">
                CITY MAPS HUB · 4 CUSTOM SLOTS
              </h2>
              <p className="text-[11px] text-slate-400">
                Upload up to 4 custom 3D city maps (.FBX / .GLB / .GLTF) — saved permanently with real ground &amp; wall physics
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center bg-slate-800 hover:bg-slate-700 cursor-pointer"
            aria-label="Close City Maps"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept=".glb,.gltf,.fbx"
          className="hidden"
          onChange={handleFileChange}
        />

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 sre-scroll">
          {status && (
            <div className="px-3.5 py-2.5 rounded-lg text-xs bg-cyan-500/15 border border-cyan-500/40 text-cyan-200">
              {status}
            </div>
          )}

          {/* Default Saharanpur Card */}
          <div
            className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
              activeSlot === 0
                ? 'bg-amber-500/10 border-amber-400/80'
                : 'bg-[#121a28] border-slate-800 hover:border-slate-600'
            }`}
          >
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-white">Default: Real Saharanpur City (UP-11)</h3>
                {activeSlot === 0 && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-bold uppercase">
                    <Check className="w-3 h-3" /> Active
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Ghanta Ghar, Junction, Hari Mandir, Police Line, Avas Vikas, Sharda Nagar, Vinod Vihar, Malhipur Rd &amp; live GPS routing
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                void onActivateSlot(0);
                setStatus('Switched back to Default Saharanpur City.');
              }}
              className={`px-4 py-2 rounded-lg text-xs font-bold uppercase cursor-pointer inline-flex items-center gap-1.5 ${
                activeSlot === 0
                  ? 'bg-slate-800 text-amber-300 border border-amber-400/40'
                  : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {activeSlot === 0 ? 'Playing Default' : 'Use Default'}
            </button>
          </div>

          {/* 4 Custom Saved City Map Slots */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {list.map((slot) => {
              const isActive = activeSlot === slot.slot;
              const isBusy = busySlot === slot.slot;
              return (
                <div
                  key={slot.slot}
                  className={`p-4 rounded-xl border space-y-3 transition-colors ${
                    isActive
                      ? 'bg-cyan-500/10 border-cyan-400/80'
                      : 'bg-[#121a28] border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-cyan-300">{slot.label}</h4>
                      <p className="text-sm font-semibold text-white truncate mt-0.5">{slot.fileName}</p>
                    </div>
                    {isActive ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-400 text-slate-950 text-[10px] font-bold uppercase shrink-0">
                        <Check className="w-3 h-3" /> Active
                      </span>
                    ) : slot.isLoaded ? (
                      <span className="px-2 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[9px] font-bold uppercase shrink-0">
                        Saved Permanently
                      </span>
                    ) : null}
                  </div>

                  {slot.isLoaded && (
                    <>
                      <div className="grid grid-cols-3 gap-1.5 text-[10px] font-mono-num text-slate-300 bg-[#0b1019] rounded-lg px-2.5 py-2 border border-slate-800">
                        <div>
                          <span className="text-slate-500 block">TRIS</span>
                          <span>{slot.triangles > 0 ? slot.triangles.toLocaleString() : 'Saved'}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">GROUND</span>
                          <span>{slot.groundMeshCount || 'Auto'}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">WALLS</span>
                          <span>{slot.colliderCount || 'Auto'}</span>
                        </div>
                      </div>

                      <label className="block space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span>Map Scale</span>
                          <span className="font-mono-num text-cyan-300">{slot.scaleMultiplier.toFixed(2)}×</span>
                        </div>
                        <input
                          type="range"
                          min={0.25}
                          max={4.0}
                          step={0.05}
                          value={slot.scaleMultiplier}
                          onChange={(e) => void onChangeScale(slot.slot, parseFloat(e.target.value))}
                          className="w-full accent-cyan-400 cursor-pointer"
                        />
                      </label>
                    </>
                  )}

                  <div className="flex flex-wrap gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => triggerUpload(slot.slot)}
                      className="flex-1 min-w-[120px] inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-50 text-slate-950 font-bold text-xs cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {isBusy ? 'Loading...' : slot.isLoaded ? 'Replace Map' : 'Upload .FBX/.GLB'}
                    </button>

                    {slot.isLoaded && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            void onActivateSlot(slot.slot).catch((err) =>
                              setStatus(`Error: ${err instanceof Error ? err.message : 'Failed'}`),
                            );
                          }}
                          className={`px-3 py-2 rounded-lg text-xs font-bold cursor-pointer ${
                            isActive
                              ? 'bg-slate-800 text-cyan-300 border border-cyan-400/40'
                              : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                          }`}
                        >
                          {isActive ? 'Loaded' : 'Play'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            onDeleteSlot(slot.slot);
                            setStatus(`Cleared Map Slot ${slot.slot}.`);
                          }}
                          className="w-9 rounded-lg bg-slate-800 hover:bg-rose-600/80 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer"
                          aria-label={`Delete Map Slot ${slot.slot}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

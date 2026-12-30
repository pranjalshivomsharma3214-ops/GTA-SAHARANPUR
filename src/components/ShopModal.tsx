import React from 'react';
import { Car, HeartPulse, Package, Shield, ShoppingCart, X, Zap } from 'lucide-react';
import type { ShopItem, VehicleKind } from '../game/types';

interface ShopModalProps {
  open: boolean;
  cash: number;
  onClose: () => void;
  onBuy: (id: string, price: number, vehicleKind?: VehicleKind) => boolean;
}

const SHOP_ITEMS: ShopItem[] = [
  { id: 'medkit', name: '2x Medkits', category: 'gear', price: 800, description: 'Restore +55 HP each on foot' },
  { id: 'grenade', name: '3x Grenades', category: 'gear', price: 1200, description: 'High-impact explosion & shockwave' },
  { id: 'armor', name: 'Tactical Armor & Full HP', category: 'gear', price: 1500, description: 'Refill armor to 100% and full health' },
  { id: 'ammo', name: '120x Ammo Crate', category: 'gear', price: 600, description: 'Full magazine and reserve refill' },
  { id: 'veh_suv', name: 'UP-11 Scorpio Beast', category: 'vehicle', price: 3000, description: 'High-poly SUV with bullbar & spare wheel', vehicleKind: 'suv' },
  { id: 'veh_sports', name: 'Saharanpur GT Coupe', category: 'vehicle', price: 5000, description: 'Fast sports coupe with rear spoiler', vehicleKind: 'sports' },
  { id: 'veh_auto', name: 'UP-11 Auto-Rickshaw', category: 'vehicle', price: 1000, description: 'Classic yellow-green city tuk-tuk', vehicleKind: 'auto' },
  { id: 'veh_sedan', name: 'Heritage Sedan UP-11', category: 'vehicle', price: 2200, description: 'Balanced cruiser for city avenues', vehicleKind: 'sedan' },
  { id: 'veh_police', name: 'UP Police Interceptor', category: 'vehicle', price: 4500, description: 'Flashing lightbar & pursuit engine', vehicleKind: 'police' },
  { id: 'veh_bike', name: 'Royal Street Bike UP-11', category: 'vehicle', price: 1800, description: 'Nimble street bike with dynamic lean physics', vehicleKind: 'bike' },
  { id: 'veh_bus', name: 'UP Roadways Express Bus', category: 'vehicle', price: 6500, description: '6-wheel intercity coach with Saharanpur livery', vehicleKind: 'bus' },
];

export const ShopModal: React.FC<ShopModalProps> = ({ open, cash, onClose, onBuy }) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
      <div className="w-full max-w-xl max-h-[85vh] flex flex-col rounded-xl bg-[#0e141f] border border-slate-700 shadow-2xl overflow-hidden text-slate-100">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-[#0b1019]">
          <div className="flex items-center gap-2.5">
            <ShoppingCart className="w-5 h-5 text-amber-400" />
            <h2 className="font-display text-lg font-bold">Saharanpur Market &amp; Garage</h2>
          </div>
          <div className="flex items-center gap-3">
            <span className="font-mono-num text-sm font-bold text-emerald-400">₹{cash.toLocaleString()}</span>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg flex items-center justify-center bg-slate-800 hover:bg-slate-700 cursor-pointer"
              aria-label="Close Shop"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 sre-scroll">
          {SHOP_ITEMS.map((item) => {
            const canAfford = cash >= item.price;
            const icon =
              item.category === 'vehicle' ? (
                <Car className="w-4 h-4 text-amber-400" />
              ) : item.id === 'medkit' ? (
                <HeartPulse className="w-4 h-4 text-emerald-400" />
              ) : item.id === 'armor' ? (
                <Shield className="w-4 h-4 text-sky-400" />
              ) : item.id === 'ammo' ? (
                <Zap className="w-4 h-4 text-yellow-400" />
              ) : (
                <Package className="w-4 h-4 text-orange-400" />
              );

            return (
              <div
                key={item.id}
                className="flex flex-col justify-between gap-2.5 p-3.5 rounded-lg bg-[#131b29] border border-slate-800"
              >
                <div>
                  <div className="flex items-center gap-2">
                    {icon}
                    <h3 className="text-sm font-semibold text-white">{item.name}</h3>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">{item.description}</p>
                </div>
                <button
                  type="button"
                  disabled={!canAfford}
                  onClick={() => onBuy(item.id, item.price, item.vehicleKind)}
                  className={`w-full py-2 rounded-lg text-xs font-bold font-mono-num transition-colors ${
                    canAfford
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950 cursor-pointer'
                      : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  Buy · ₹{item.price.toLocaleString()}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

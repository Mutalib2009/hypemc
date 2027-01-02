import React, { useEffect, useMemo, useState } from 'react';
import { Backpack, Hand, Trash2 } from 'lucide-react';
import type { BotRuntimeSnapshot, InventoryItemSnapshot } from '@shared/types';
import { api } from '../lib/api';

interface InventoryViewProps {
  bots: BotRuntimeSnapshot[];
  selectedBotId: string | null;
  onSelectBot: (id: string) => void;
  onNotify: (level: 'info' | 'warn' | 'error' | 'success', title: string, message: string) => void;
}

const ARMOR_SLOTS = [
  { slot: 5, label: 'Kask' },
  { slot: 6, label: 'Zırh' },
  { slot: 7, label: 'Pantolon' },
  { slot: 8, label: 'Bot' },
  { slot: 45, label: 'Off-Hand' },
];

function equipDestinationForSlot(slot: number): 'hand' | 'off-hand' | 'head' | 'torso' | 'legs' | 'feet' {
  switch (slot) {
    case 5:
      return 'head';
    case 6:
      return 'torso';
    case 7:
      return 'legs';
    case 8:
      return 'feet';
    case 45:
      return 'off-hand';
    default:
      return 'hand';
  }
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  bots,
  selectedBotId,
  onSelectBot,
  onNotify,
}) => {
  const bot = bots.find((b) => b.id === selectedBotId) ?? bots[0] ?? null;
  const botId = bot?.id ?? null;
  const [hoveredSlot, setHoveredSlot] = useState<number | null>(null);

  useEffect(() => {
    setHoveredSlot(null);
  }, [botId]);

  const bySlot = useMemo(() => {
    const map = new Map<number, InventoryItemSnapshot>();
    if (bot) {
      for (const item of bot.inventory) map.set(item.slot, item);
    }
    return map;
  }, [bot]);
  const hovered = hoveredSlot !== null ? bySlot.get(hoveredSlot) ?? null : null;

  if (!bot) {
    return (
      <div className="hud-panel rounded-xl p-10 text-center text-xs text-slate-400">
        Envanter görüntülemek için önce bir bot ekleyin.
      </div>
    );
  }

  const doAction = async (payload: Record<string, unknown>, label: string) => {
    try {
      await api.inventoryAction(bot.id, payload);
      onNotify('success', label, 'İşlem gönderildi.');
    } catch (err) {
      onNotify('error', label, err instanceof Error ? err.message : String(err));
    }
  };

  const renderSlot = (slot: number, label?: string) => {
    const item = bySlot.get(slot);
    const durPct =
      item && item.durability !== undefined && item.maxDurability
        ? Math.max(0, Math.min(100, (item.durability / item.maxDurability) * 100))
        : null;

    return (
      <div
        key={slot}
        onMouseEnter={() => setHoveredSlot(item ? slot : null)}
        onMouseLeave={() => setHoveredSlot(null)}
        onClick={() => item && doAction({ action: 'equip', slot, destination: equipDestinationForSlot(slot) }, 'Eşya Kuşan')}
        className={`relative h-16 rounded-lg border flex flex-col items-center justify-center p-1 text-center transition cursor-pointer ${
          item
            ? 'bg-slate-800/75 border-slate-500/35 hover:border-cyan-400/55'
            : 'bg-slate-950/60 border-slate-800/70'
        }`}
        title={item ? `${item.displayName} x${item.count}` : label ?? `Slot ${slot}`}
      >
        {label && !item && <span className="text-[9px] font-mono text-slate-600">{label}</span>}
        {item && (
          <>
            <span className="text-[9px] font-mono text-slate-200 leading-tight line-clamp-2 break-all">
              {item.displayName}
            </span>
            <span className="absolute bottom-1 right-1.5 text-[10px] font-mono font-bold text-cyan-300 tabular">
              {item.count}
            </span>
            {durPct !== null && (
              <div className="absolute bottom-1 left-1 right-6 h-1 bg-slate-900 rounded-full overflow-hidden">
                <div
                  className={`h-full ${durPct > 50 ? 'bg-emerald-400' : durPct > 25 ? 'bg-amber-400' : 'bg-red-400'}`}
                  style={{ width: `${durPct}%` }}
                />
              </div>
            )}
          </>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {bots.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => onSelectBot(b.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-mono border cursor-pointer ${
              b.id === bot.id
                ? 'bg-cyan-500/20 border-cyan-400/45 text-cyan-200'
                : 'bg-slate-900/70 border-slate-700/60 text-slate-400 hover:text-slate-100'
            }`}
          >
            {b.profile.name}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-8 hud-panel rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
              <Backpack className="w-4 h-4 text-cyan-400" />
              <span>Canlı Envanter Izgarası ({bot.inventory.length} dolu slot)</span>
            </div>
            <button
              type="button"
              onClick={() => doAction({ action: 'use_hand' }, 'Eşya Kullan')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs cursor-pointer"
            >
              <Hand className="w-3.5 h-3.5" /> Eldekini Kullan
            </button>
          </div>

          {/* Armor & Offhand */}
          <div>
            <div className="text-[10px] font-mono text-slate-400 mb-1.5 uppercase">Ekipman & Off-Hand</div>
            <div className="grid grid-cols-5 gap-2 max-w-md">{ARMOR_SLOTS.map((a) => renderSlot(a.slot, a.label))}</div>
          </div>

          {/* Main Inventory 9-35 */}
          <div>
            <div className="text-[10px] font-mono text-slate-400 mb-1.5 uppercase">Ana Envanter</div>
            <div className="grid grid-cols-9 gap-1.5">
              {Array.from({ length: 27 }, (_, i) => renderSlot(9 + i))}
            </div>
          </div>

          {/* Hotbar 36-44 */}
          <div>
            <div className="text-[10px] font-mono text-cyan-400 mb-1.5 uppercase">Hotbar (Tıkla → Ele Al)</div>
            <div className="grid grid-cols-9 gap-1.5">
              {Array.from({ length: 9 }, (_, i) => renderSlot(36 + i, String(i + 1)))}
            </div>
          </div>
        </div>

        {/* Tooltip Inspector */}
        <div className="xl:col-span-4 hud-panel rounded-xl p-4 space-y-3 h-fit">
          <div className="text-xs font-semibold text-slate-100">Eşya Detayları</div>
          {hovered ? (
            <div className="space-y-2 text-xs font-mono">
              <div className="text-sm font-semibold text-cyan-300 font-sans">{hovered.displayName}</div>
              <div className="text-slate-400">ID: {hovered.name}</div>
              <div className="text-slate-300 tabular">Slot: #{hovered.slot} • Adet: {hovered.count}</div>
              {hovered.durability !== undefined && hovered.maxDurability && (
                <div className="text-slate-300 tabular">
                  Dayanıklılık: {hovered.durability} / {hovered.maxDurability}
                </div>
              )}
              {hovered.enchants && hovered.enchants.length > 0 && (
                <div className="pt-1 space-y-1">
                  <div className="text-[10px] text-amber-300 uppercase">Büyüler</div>
                  {hovered.enchants.map((en, i) => (
                    <div key={i} className="text-[11px] text-slate-200">
                      • {en}
                    </div>
                  ))}
                </div>
              )}
              <div className="pt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => doAction({ action: 'equip', slot: hovered.slot, destination: equipDestinationForSlot(hovered.slot) }, 'Ele Al')}
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-xs cursor-pointer"
                >
                  Ele Al
                </button>
                <button
                  type="button"
                  onClick={() => doAction({ action: 'drop', slot: hovered.slot, all: true }, 'Yere At')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-500/15 border border-red-500/35 text-red-300 text-xs cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> At
                </button>
              </div>
            </div>
          ) : (
            <div className="text-xs text-slate-500 py-8 text-center">
              Detaylarını görmek için bir eşyanın üzerine gelin.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import {
  Box,
  Compass,
  Crosshair,
  Home,
  Navigation,
  Package,
  Shield,
  Square,
  Users,
} from 'lucide-react';
import type { BotRuntimeSnapshot } from '@shared/types';
import { api } from '../lib/api';
import { RadarCanvas } from '../components/RadarCanvas';

interface LiveControlViewProps {
  bots: BotRuntimeSnapshot[];
  selectedBotId: string | null;
  onSelectBot: (id: string) => void;
  onNotify: (level: 'info' | 'warn' | 'error' | 'success', title: string, message: string) => void;
}

export const LiveControlView: React.FC<LiveControlViewProps> = ({
  bots,
  selectedBotId,
  onSelectBot,
  onNotify,
}) => {
  const bot = bots.find((b) => b.id === selectedBotId) ?? bots[0] ?? null;
  const [x, setX] = useState('0');
  const [y, setY] = useState('64');
  const [z, setZ] = useState('0');
  const [player, setPlayer] = useState('');
  const [blockName, setBlockName] = useState('oak_log');
  const [blockCount, setBlockCount] = useState(16);
  const [radarRange, setRadarRange] = useState(48);

  if (!bot) {
    return (
      <div className="hud-panel rounded-xl p-10 text-center text-xs text-slate-400">
        Canlı kontrol ve radar için önce en az bir bot ekleyin.
      </div>
    );
  }

  const sendNav = async (payload: Record<string, unknown>, label: string) => {
    if (payload.mode === 'goto') {
      const coords = [payload.x, payload.y, payload.z];
      if (!coords.every((value) => typeof value === 'number' && Number.isFinite(value))) {
        onNotify('warn', label, 'Geçerli X, Y, Z koordinatları girin.');
        return;
      }
    }
    if (payload.mode === 'collect' && !String(payload.blockName ?? '').trim()) {
      onNotify('warn', label, 'Toplanacak blok adını girin (örn. oak_log).');
      return;
    }
    try {
      await api.sendNavigation(bot.id, payload);
      onNotify('success', label, `${bot.profile.name} güncellendi.`);
    } catch (err) {
      onNotify('error', label, err instanceof Error ? err.message : String(err));
    }
  };

  const toggleModule = async (patch: Record<string, unknown>, label: string) => {
    try {
      await api.updateBot(bot.id, { modules: patch });
      onNotify('success', label, `${bot.profile.name} ayarı kaydedildi.`);
    } catch (err) {
      onNotify('error', label, err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="space-y-4">
      {/* Bot Selector Bar */}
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
        {/* Left: 2D Radar */}
        <div className="xl:col-span-5 hud-panel rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
              <Crosshair className="w-4 h-4 text-cyan-400" />
              <span>Canlı 2D Radar</span>
            </div>
            <select
              value={radarRange}
              onChange={(e) => setRadarRange(Number(e.target.value))}
              className="hud-input px-2 py-1 rounded text-[11px] font-mono"
            >
              <option value={24}>24m</option>
              <option value={48}>48m</option>
              <option value={64}>64m</option>
            </select>
          </div>

          <RadarCanvas entities={bot.radar} yaw={bot.yaw} range={radarRange} size={300} />

          <div className="flex items-center justify-center gap-4 text-[10px] font-mono text-slate-400">
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-cyan-400" /> Oyuncu</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-400" /> Düşman</span>
            <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-400" /> Pasif</span>
          </div>

          <div className="max-h-36 overflow-y-auto border-t border-slate-400/10 pt-2 space-y-1 text-[11px] font-mono">
            {bot.radar.length === 0 ? (
              <div className="text-slate-500 text-center py-2">Yakında varlık yok</div>
            ) : (
              bot.radar.slice(0, 12).map((ent) => (
                <div key={ent.id} className="flex items-center justify-between text-slate-300">
                  <span className="truncate">
                    <span className={ent.kind === 'player' ? 'text-cyan-300' : ent.kind === 'hostile' ? 'text-red-300' : 'text-emerald-300'}>
                      ●
                    </span>{' '}
                    {ent.name}
                  </span>
                  <span className="text-slate-400 tabular">{ent.distance.toFixed(1)}m</span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right: Navigation + Modules */}
        <div className="xl:col-span-7 space-y-4">
          {/* Navigation Panel */}
          <div className="hud-panel rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                <Compass className="w-4 h-4 text-emerald-400" />
                <span>Navigasyon & Görevler</span>
              </div>
              <span className="text-[11px] font-mono text-cyan-300">{bot.activeTask ?? 'Boşta'}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input value={x} onChange={(e) => setX(e.target.value)} placeholder="X" className="hud-input sm:col-span-3 px-2.5 py-1.5 rounded-lg text-xs font-mono tabular" />
              <input value={y} onChange={(e) => setY(e.target.value)} placeholder="Y" className="hud-input sm:col-span-3 px-2.5 py-1.5 rounded-lg text-xs font-mono tabular" />
              <input value={z} onChange={(e) => setZ(e.target.value)} placeholder="Z" className="hud-input sm:col-span-3 px-2.5 py-1.5 rounded-lg text-xs font-mono tabular" />
              <button
                type="button"
                onClick={() => sendNav({ mode: 'goto', x: Number(x), y: Number(y), z: Number(z) }, 'Hedefe Git')}
                className="sm:col-span-3 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/35 text-emerald-200 text-xs font-medium cursor-pointer"
              >
                <Navigation className="w-3.5 h-3.5" /> Git
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                value={player}
                onChange={(e) => setPlayer(e.target.value)}
                placeholder="Oyuncu adı (takip / orbit)"
                className="hud-input sm:col-span-6 px-2.5 py-1.5 rounded-lg text-xs font-mono"
              />
              <button
                type="button"
                onClick={() => player.trim() && sendNav({ mode: 'follow', player: player.trim(), range: 2.5 }, 'Oyuncu Takibi')}
                className="sm:col-span-3 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/35 text-cyan-200 text-xs font-medium cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" /> Takip
              </button>
              <button
                type="button"
                onClick={() => player.trim() && sendNav({ mode: 'orbit', player: player.trim(), radius: 4 }, 'Orbit')}
                className="sm:col-span-3 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/35 text-amber-200 text-xs font-medium cursor-pointer"
              >
                Orbit
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                value={blockName}
                onChange={(e) => setBlockName(e.target.value)}
                placeholder="Blok (örn. oak_log)"
                className="hud-input sm:col-span-5 px-2.5 py-1.5 rounded-lg text-xs font-mono"
              />
              <input
                type="number"
                min={1}
                max={64}
                value={blockCount}
                onChange={(e) => setBlockCount(Number(e.target.value))}
                className="hud-input sm:col-span-2 px-2.5 py-1.5 rounded-lg text-xs font-mono tabular"
              />
              <button
                type="button"
                onClick={() => sendNav({ mode: 'collect', blockName: blockName.trim(), count: blockCount }, 'Blok Topla')}
                className="sm:col-span-3 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600/40 text-slate-200 text-xs cursor-pointer"
              >
                <Box className="w-3.5 h-3.5" /> Topla
              </button>
              <button
                type="button"
                onClick={() => sendNav({ mode: 'deposit', radius: 8 }, 'Sandığa Aktar')}
                className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600/40 text-slate-200 text-xs cursor-pointer"
              >
                <Package className="w-3.5 h-3.5" /> Depo
              </button>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => sendNav({ mode: 'set_home' }, 'Home Kaydet')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600/40 text-slate-200 text-xs cursor-pointer"
              >
                <Home className="w-3.5 h-3.5" /> Mevcut Konumu Home Yap
              </button>
              <button
                type="button"
                onClick={() => sendNav({ mode: 'home' }, 'Eve Dön')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-200 text-xs cursor-pointer"
              >
                Eve Dön
              </button>
              <button
                type="button"
                onClick={() => sendNav({ mode: 'stop' }, 'Hareketi Durdur')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-red-300 text-xs cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" /> Durdur
              </button>
            </div>
          </div>

          {/* Modular Feature Toggles */}
          <div className="hud-panel rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
              <Shield className="w-4 h-4 text-amber-400" />
              <span>Ultimate Otomasyon Modülleri</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              {[
                {
                  label: 'Anti-AFK Motoru',
                  checked: bot.profile.modules.antiAfk.enabled,
                  onChange: (v: boolean) =>
                    toggleModule({ antiAfk: { ...bot.profile.modules.antiAfk, enabled: v } }, 'Anti-AFK'),
                },
                {
                  label: 'Anti-AFK Aktif Yürüme',
                  checked: bot.profile.modules.antiAfk.walk ?? true,
                  onChange: (v: boolean) =>
                    toggleModule({ antiAfk: { ...bot.profile.modules.antiAfk, walk: v } }, 'Anti-AFK Hareket'),
                },
                {
                  label: 'Otomatik Yemek (Auto-Eat)',
                  checked: bot.profile.modules.survival.autoEatEnabled,
                  onChange: (v: boolean) =>
                    toggleModule({ survival: { ...bot.profile.modules.survival, autoEatEnabled: v } }, 'Auto-Eat'),
                },
                {
                  label: 'Otomatik Zırh Kuşanma',
                  checked: bot.profile.modules.survival.autoArmorEnabled,
                  onChange: (v: boolean) =>
                    toggleModule({ survival: { ...bot.profile.modules.survival, autoArmorEnabled: v } }, 'Auto-Armor'),
                },
                {
                  label: 'Otomatik Balıkçılık',
                  checked: bot.profile.modules.survival.autoFishEnabled,
                  onChange: (v: boolean) =>
                    toggleModule({ survival: { ...bot.profile.modules.survival, autoFishEnabled: v } }, 'Auto-Fish'),
                },
                {
                  label: 'Otomatik Yeniden Doğma',
                  checked: bot.profile.modules.survival.autoRespawnEnabled ?? true,
                  onChange: (v: boolean) =>
                    toggleModule(
                      { survival: { ...bot.profile.modules.survival, autoRespawnEnabled: v } },
                      'Otomatik Yeniden Doğma'
                    ),
                },
                {
                  label: 'Düşük Can Güvenli Çıkış',
                  checked: bot.profile.modules.survival.autoDisconnectEnabled,
                  onChange: (v: boolean) =>
                    toggleModule(
                      { survival: { ...bot.profile.modules.survival, autoDisconnectEnabled: v } },
                      'Güvenli Çıkış'
                    ),
                },
                {
                  label: 'Mob Savunma Modülü',
                  checked: bot.profile.modules.defense.enabled,
                  onChange: (v: boolean) =>
                    toggleModule({ defense: { ...bot.profile.modules.defense, enabled: v } }, 'Savunma'),
                },
              ].map((item) => (
                <label
                  key={item.label}
                  className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-slate-900/70 border border-slate-400/12 cursor-pointer hover:border-cyan-500/30"
                >
                  <span className="text-slate-200">{item.label}</span>
                  <input
                    type="checkbox"
                    checked={item.checked}
                    onChange={(e) => item.onChange(e.target.checked)}
                    className="accent-cyan-400 w-4 h-4"
                  />
                </label>
              ))}
            </div>

            {/* Plugin Status Badges */}
            {bot.pluginStatus.length > 0 && (
              <div className="pt-2 border-t border-slate-400/10 flex flex-wrap gap-1.5 text-[10px] font-mono">
                {bot.pluginStatus.map((ps) => (
                  <span
                    key={ps.name}
                    title={ps.reason ?? 'Yüklendi'}
                    className={`px-2 py-0.5 rounded border ${
                      ps.loaded
                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                        : 'bg-amber-500/15 border-amber-500/35 text-amber-300'
                    }`}
                  >
                    {ps.name}: {ps.loaded ? 'OK' : 'DEVRE DIŞI'}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

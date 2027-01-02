import React, { useEffect, useState } from 'react';
import { Bell, Plus, Send, Trash2, Workflow } from 'lucide-react';
import type { AutomationRule, NotificationSettings } from '@shared/types';
import { api } from '../lib/api';

interface RulesViewProps {
  onNotify: (level: 'info' | 'warn' | 'error' | 'success', title: string, message: string) => void;
}

export const RulesView: React.FC<RulesViewProps> = ({ onNotify }) => {
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [notif, setNotif] = useState<NotificationSettings | null>(null);

  const [name, setName] = useState('');
  const [triggerType, setTriggerType] = useState<'interval' | 'event'>('interval');
  const [intervalSec, setIntervalSec] = useState(120);
  const [eventName, setEventName] = useState<'join' | 'death' | 'low_health' | 'private_message' | 'kick' | 'error'>('kick');
  const [actionType, setActionType] = useState<'chat' | 'command' | 'notify'>('chat');
  const [actionTarget, setActionTarget] = useState('ALL');
  const [actionText, setActionText] = useState('/ping');

  const [discordUrl, setDiscordUrl] = useState('');
  const [telegramToken, setTelegramToken] = useState('');
  const [telegramChatId, setTelegramChatId] = useState('');

  const loadAll = async () => {
    try {
      const [r, n] = await Promise.all([api.getRules(), api.getNotifications()]);
      setRules(r.rules);
      setNotif(n);
      setTelegramChatId(n.telegramChatId);
    } catch (err) {
      onNotify('error', 'Yükleme Hatası', err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !actionText.trim()) return;
    try {
      await api.saveRule({
        name: name.trim(),
        enabled: true,
        trigger:
          triggerType === 'interval'
            ? { type: 'interval', intervalMs: Math.max(1000, intervalSec * 1000) }
            : { type: 'event', event: eventName },
        actions: [
          actionType === 'notify'
            ? { type: 'notify', title: name.trim(), message: actionText.trim() }
            : actionType === 'command'
            ? { type: 'command', target: actionTarget, command: actionText.trim() }
            : { type: 'chat', target: actionTarget, message: actionText.trim() },
        ],
        cooldownMs: 5000,
      });
      setName('');
      onNotify('success', 'Kural Eklendi', 'Zamanlayıcı / otomasyon kuralı kaydedildi.');
      await loadAll();
    } catch (err) {
      onNotify('error', 'Kural Hatası', err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveNotif = async () => {
    if (!notif) return;
    try {
      const payload: Record<string, unknown> = {
        discordEnabled: notif.discordEnabled,
        telegramEnabled: notif.telegramEnabled,
        telegramChatId,
        events: notif.events,
        rateLimitMs: notif.rateLimitMs,
      };
      if (discordUrl.trim()) payload.discordWebhookUrl = discordUrl.trim();
      if (telegramToken.trim()) payload.telegramBotToken = telegramToken.trim();
      const updated = await api.updateNotifications(payload);
      setNotif(updated);
      setDiscordUrl('');
      setTelegramToken('');
      onNotify('success', 'Kaydedildi', 'Bildirim ayarları güncellendi.');
    } catch (err) {
      onNotify('error', 'Kayıt Hatası', err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
      {/* Left: Rules Engine */}
      <div className="xl:col-span-7 space-y-4">
        <form onSubmit={handleAddRule} className="hud-panel rounded-xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
            <Workflow className="w-4 h-4 text-cyan-400" />
            <span>Yeni Kural & Zamanlayıcı</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Kural adı (örn. Saatlik Duyuru)"
              className="hud-input px-3 py-2 rounded-lg text-xs"
            />
            <div className="flex gap-2">
              <select
                value={triggerType}
                onChange={(e) => setTriggerType(e.target.value as 'interval' | 'event')}
                className="hud-input flex-1 px-2.5 py-2 rounded-lg text-xs"
              >
                <option value="interval">Zamanlayıcı (Aralık)</option>
                <option value="event">Olay Bazlı</option>
              </select>
              {triggerType === 'interval' ? (
                <input
                  type="number"
                  min={5}
                  value={intervalSec}
                  onChange={(e) => setIntervalSec(Number(e.target.value))}
                  className="hud-input w-24 px-2 py-2 rounded-lg text-xs font-mono tabular"
                  title="Saniye"
                />
              ) : (
                <select
                  value={eventName}
                  onChange={(e) => setEventName(e.target.value as typeof eventName)}
                  className="hud-input w-36 px-2 py-2 rounded-lg text-xs"
                >
                  <option value="join">Giriş (Join)</option>
                  <option value="kick">Kick</option>
                  <option value="death">Ölüm</option>
                  <option value="low_health">Düşük Can</option>
                  <option value="private_message">Özel Mesaj</option>
                  <option value="error">Hata</option>
                </select>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <select
              value={actionType}
              onChange={(e) => setActionType(e.target.value as typeof actionType)}
              className="hud-input sm:col-span-3 px-2.5 py-2 rounded-lg text-xs"
            >
              <option value="chat">Sohbet Mesajı</option>
              <option value="command">Komut Çalıştır</option>
              <option value="notify">Webhook Bildir</option>
            </select>
            {actionType !== 'notify' && (
              <input
                value={actionTarget}
                onChange={(e) => setActionTarget(e.target.value)}
                placeholder="ALL / SELF / GROUP:..."
                className="hud-input sm:col-span-3 px-2.5 py-2 rounded-lg text-xs font-mono"
              />
            )}
            <input
              value={actionText}
              onChange={(e) => setActionText(e.target.value)}
              placeholder="Mesaj / komut / bildirim metni"
              className={`hud-input px-3 py-2 rounded-lg text-xs font-mono ${
                actionType !== 'notify' ? 'sm:col-span-6' : 'sm:col-span-9'
              }`}
            />
          </div>

          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs font-medium cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Kuralı Ekle
          </button>
        </form>

        <div className="hud-panel rounded-xl p-4 space-y-2.5">
          <div className="text-xs font-semibold text-slate-200">Kayıtlı Kurallar ({rules.length})</div>
          {rules.length === 0 ? (
            <div className="text-xs text-slate-500 py-6 text-center">Henüz otomasyon kuralı tanımlanmadı.</div>
          ) : (
            rules.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-slate-900/75 border border-slate-400/12"
              >
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-100">{r.name}</div>
                  <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                    {r.trigger.type === 'interval'
                      ? `Her ${Math.round(r.trigger.intervalMs / 1000)}sn`
                      : `Olay: ${r.trigger.event}`}{' '}
                    • {r.actions.map((a) => a.type).join(', ')}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await api.deleteRule(r.id);
                      await loadAll();
                    } catch (err) {
                      onNotify('error', 'Silme Hatası', err instanceof Error ? err.message : String(err));
                    }
                  }}
                  className="p-1.5 rounded text-slate-400 hover:text-red-300 hover:bg-red-500/15 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Right: Webhooks & Notifications */}
      <div className="xl:col-span-5 hud-panel rounded-xl p-4 space-y-3 h-fit">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
          <Bell className="w-4 h-4 text-amber-400" />
          <span>Discord & Telegram Bildirimleri</span>
        </div>

        {notif && (
          <div className="space-y-3 text-xs">
            <label className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-900/70 border border-slate-400/12 cursor-pointer">
              <span>Discord Webhook Aktif</span>
              <input
                type="checkbox"
                checked={notif.discordEnabled}
                onChange={(e) => setNotif({ ...notif, discordEnabled: e.target.checked })}
                className="accent-cyan-400"
              />
            </label>
            <input
              type="password"
              value={discordUrl}
              onChange={(e) => setDiscordUrl(e.target.value)}
              placeholder={
                notif.discordWebhookUrlConfigured ? '•••••••• (kayıtlı — değiştirmek için gir)' : 'Discord Webhook URL'
              }
              className="hud-input w-full px-3 py-2 rounded-lg text-xs font-mono"
            />

            <label className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-900/70 border border-slate-400/12 cursor-pointer">
              <span>Telegram Bot Aktif</span>
              <input
                type="checkbox"
                checked={notif.telegramEnabled}
                onChange={(e) => setNotif({ ...notif, telegramEnabled: e.target.checked })}
                className="accent-cyan-400"
              />
            </label>
            <input
              type="password"
              value={telegramToken}
              onChange={(e) => setTelegramToken(e.target.value)}
              placeholder={
                notif.telegramBotTokenConfigured ? '•••••••• (kayıtlı — değiştirmek için gir)' : 'Telegram Bot Token'
              }
              className="hud-input w-full px-3 py-2 rounded-lg text-xs font-mono"
            />
            <input
              type="text"
              value={telegramChatId}
              onChange={(e) => setTelegramChatId(e.target.value)}
              placeholder="Telegram Chat ID"
              className="hud-input w-full px-3 py-2 rounded-lg text-xs font-mono"
            />

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={handleSaveNotif}
                className="flex-1 px-3 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/35 text-emerald-200 font-medium cursor-pointer"
              >
                Ayarları Kaydet
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await api.testNotifications();
                    onNotify('info', 'Test Gönderildi', 'Etkin kanallara test bildirimi yollandı.');
                  } catch (err) {
                    onNotify('error', 'Test Hatası', err instanceof Error ? err.message : String(err));
                  }
                }}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600/40 text-slate-200 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" /> Test
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

import { createRequire } from 'node:module';
import type { Bot } from 'mineflayer';
import type { PluginStatus } from '../../shared/types.js';
import { compareMcVersions } from '../version-engine/registry.js';

const require = createRequire(import.meta.url);

export interface LoadedPlugins {
  status: PluginStatus[];
  pathfinder?: {
    pathfinder: unknown;
    Movements: new (bot: Bot) => Record<string, unknown>;
    goals: {
      GoalNear: new (x: number, y: number, z: number, range: number) => unknown;
      GoalFollow: new (entity: unknown, range: number) => unknown;
      GoalBlock: new (x: number, y: number, z: number) => unknown;
    };
  };
  autoEatAvailable: boolean;
  collectBlockAvailable: boolean;
  pvpAvailable: boolean;
  armorManagerAvailable: boolean;
}

interface PluginSpec {
  name: string;
  pkg: string;
  minVersion?: string;
  maxVersion?: string;
  extract: (mod: unknown) => ((bot: Bot) => void) | undefined;
}

const PLUGIN_SPECS: PluginSpec[] = [
  {
    name: 'pathfinder',
    pkg: 'mineflayer-pathfinder',
    minVersion: '1.8',
    maxVersion: '26.1.2',
    extract: (mod) => (mod as { pathfinder?: (bot: Bot) => void }).pathfinder,
  },
  {
    name: 'auto-eat',
    pkg: 'mineflayer-auto-eat',
    minVersion: '1.8',
    maxVersion: '26.1.2',
    extract: (mod) => {
      const m = mod as { loader?: (bot: Bot) => void; plugin?: (bot: Bot) => void };
      return m.loader ?? m.plugin;
    },
  },
  {
    name: 'collectblock',
    pkg: 'mineflayer-collectblock',
    minVersion: '1.12',
    maxVersion: '26.1.2',
    extract: (mod) => (mod as { plugin?: (bot: Bot) => void }).plugin,
  },
  {
    name: 'pvp',
    pkg: 'mineflayer-pvp',
    minVersion: '1.8',
    maxVersion: '26.1.2',
    extract: (mod) => (mod as { plugin?: (bot: Bot) => void }).plugin,
  },
  {
    name: 'armor-manager',
    pkg: 'mineflayer-armor-manager',
    minVersion: '1.8',
    maxVersion: '26.1.2',
    extract: (mod) => (typeof mod === 'function' ? (mod as (bot: Bot) => void) : undefined),
  },
];

/**
 * Safely loads optional Mineflayer plugins with version checks and graceful degradation.
 * A failing or unsupported plugin NEVER crashes the bot or backend.
 */
export function loadBotPluginsSafely(bot: Bot, effectiveClientVersion: string): LoadedPlugins {
  const status: PluginStatus[] = [];
  const result: LoadedPlugins = {
    status,
    autoEatAvailable: false,
    collectBlockAvailable: false,
    pvpAvailable: false,
    armorManagerAvailable: false,
  };

  for (const spec of PLUGIN_SPECS) {
    if (spec.minVersion && compareMcVersions(effectiveClientVersion, spec.minVersion) < 0) {
      status.push({
        name: spec.name,
        loaded: false,
        degraded: true,
        reason: `İstemci sürümü (${effectiveClientVersion}) < minimum (${spec.minVersion})`,
      });
      continue;
    }

    if (spec.maxVersion && compareMcVersions(effectiveClientVersion, spec.maxVersion) > 0) {
      status.push({
        name: spec.name,
        loaded: false,
        degraded: true,
        reason: `Sürüm (${effectiveClientVersion}) için henüz doğrulanmadı`,
      });
      continue;
    }

    try {
      const mod = require(spec.pkg) as unknown;
      const fn = spec.extract(mod);
      if (typeof fn !== 'function') {
        status.push({
          name: spec.name,
          loaded: false,
          degraded: true,
          reason: 'Eklenti dışa aktarım fonksiyonu bulunamadı',
        });
        continue;
      }

      bot.loadPlugin(fn);
      status.push({ name: spec.name, loaded: true, degraded: false });

      if (spec.name === 'pathfinder') {
        const pf = mod as LoadedPlugins['pathfinder'];
        result.pathfinder = pf;
      } else if (spec.name === 'auto-eat') {
        result.autoEatAvailable = true;
      } else if (spec.name === 'collectblock') {
        result.collectBlockAvailable = true;
      } else if (spec.name === 'pvp') {
        result.pvpAvailable = true;
      } else if (spec.name === 'armor-manager') {
        result.armorManagerAvailable = true;
      }
    } catch (err) {
      status.push({
        name: spec.name,
        loaded: false,
        degraded: true,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return result;
}

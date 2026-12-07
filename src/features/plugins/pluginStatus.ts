import type { PluginListEntry } from '@/types';

/**
 * One derived status per installed plugin, answering "is this plugin working?".
 *
 * Backend contract (CLIProxyAPI `ListPlugins`):
 * `effective_enabled = plugins.enabled && enabled && registered`, where `enabled` is
 * `plugins.configs.<id>.enabled` (false when the plugin has no config entry) and `registered`
 * means the plugin host currently has the plugin loaded.
 */
export type PluginStatusKind =
  | 'builtin'
  | 'active'
  | 'disabled'
  | 'paused'
  | 'notRegistered'
  | 'inactive';

/** Transient states shown in place of the derived status while a mutation is in flight. */
export type PluginTransientStatus = 'applying' | 'removing';

export type PluginRowStatus = PluginStatusKind | PluginTransientStatus;

export type PluginStatusTone = 'success' | 'muted' | 'warning' | 'pending';

type PluginStatusInput = Pick<PluginListEntry, 'path' | 'enabled' | 'registered' | 'effectiveEnabled'>;

/**
 * A plugin compiled into the binary has no source path on disk: the host registers it before
 * any dynamic plugin is scanned, so `plugins.enabled` never applies to it. Reported as
 * `registered` with an empty `path`.
 */
export function isBuiltinPlugin(plugin: Pick<PluginListEntry, 'path' | 'registered'>): boolean {
  return plugin.registered && !plugin.path.trim();
}

export function getPluginStatus(
  plugin: PluginStatusInput,
  pluginsEnabled: boolean
): PluginStatusKind {
  if (isBuiltinPlugin(plugin)) return 'builtin';
  if (plugin.effectiveEnabled) return 'active';
  if (!plugin.enabled) return 'disabled';
  if (!pluginsEnabled) return 'paused';
  if (!plugin.registered) return 'notRegistered';
  // Unreachable with the current backend formula; kept so a future backend condition
  // cannot make an enabled, non-effective plugin look healthy.
  return 'inactive';
}

export const PLUGIN_STATUS_TONE: Record<PluginRowStatus, PluginStatusTone> = {
  builtin: 'success',
  active: 'success',
  disabled: 'muted',
  paused: 'muted',
  notRegistered: 'warning',
  inactive: 'warning',
  applying: 'pending',
  removing: 'pending',
};

export const PLUGIN_STATUS_LABEL_KEY: Record<PluginRowStatus, string> = {
  builtin: 'plugin_management.status_builtin',
  active: 'plugin_management.status_effective',
  disabled: 'plugin_management.status_disabled',
  paused: 'plugin_management.status_paused',
  notRegistered: 'plugin_management.not_registered',
  inactive: 'plugin_management.status_inactive',
  applying: 'plugin_management.status_applying',
  removing: 'plugin_management.status_removing',
};

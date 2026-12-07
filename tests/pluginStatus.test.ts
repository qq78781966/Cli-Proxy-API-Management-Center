import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import {
  getPluginStatus,
  isBuiltinPlugin,
  PLUGIN_STATUS_LABEL_KEY,
  PLUGIN_STATUS_TONE,
  type PluginRowStatus,
} from '../src/features/plugins/pluginStatus';

/** A dynamically scanned plugin always has an on-disk path; built-ins have none. */
const entry = (
  enabled: boolean,
  registered: boolean,
  effectiveEnabled: boolean,
  path = 'plugins/scanned'
) => ({ path, enabled, registered, effectiveEnabled });

const builtin = () => entry(false, true, false, '');

describe('plugin row status', () => {
  test('an effective plugin is active', () => {
    expect(getPluginStatus(entry(true, true, true), true)).toBe('active');
  });

  test('effective_enabled wins over every other flag', () => {
    // The backend owns the effective formula; the UI never second-guesses it.
    expect(getPluginStatus(entry(false, false, true), false)).toBe('active');
  });

  test('a plugin switched off is disabled, whatever the global switch says', () => {
    expect(getPluginStatus(entry(false, true, false), true)).toBe('disabled');
    expect(getPluginStatus(entry(false, false, false), true)).toBe('disabled');
    expect(getPluginStatus(entry(false, true, false), false)).toBe('disabled');
  });

  test('an enabled plugin under a disabled global switch is paused', () => {
    expect(getPluginStatus(entry(true, false, false), false)).toBe('paused');
    expect(getPluginStatus(entry(true, true, false), false)).toBe('paused');
  });

  test('an enabled plugin missing from the runtime is not registered', () => {
    expect(getPluginStatus(entry(true, false, false), true)).toBe('notRegistered');
  });

  test('an enabled, registered plugin that is still not effective is inactive', () => {
    expect(getPluginStatus(entry(true, true, false), true)).toBe('inactive');
  });

  test('a compiled-in plugin is built-in, not disabled', () => {
    // Built-ins are registered before dynamic plugins are scanned and carry no path; the
    // host never consults plugins.enabled for them, so "disabled" would be a lie.
    expect(isBuiltinPlugin(builtin())).toBe(true);
    expect(getPluginStatus(builtin(), false)).toBe('builtin');
    expect(getPluginStatus(builtin(), true)).toBe('builtin');
  });

  test('a scanned plugin is not built-in even when the path is untrimmed', () => {
    expect(isBuiltinPlugin({ path: ' plugins/scanned ', registered: true })).toBe(false);
    expect(isBuiltinPlugin({ path: '', registered: false })).toBe(false);
  });

  test('built-in plugin copy lives under plugin_management', () => {
    // These keys are rendered directly by the row and the page banner; a misplaced key shows up
    // as a raw "plugin_management.builtin_badge" in the UI, which locale parity cannot catch
    // because every locale can be wrong in the same way.
    const messages = JSON.parse(
      readFileSync(new URL('../src/i18n/locales/en.json', import.meta.url), 'utf8')
    ) as { plugin_management: Record<string, unknown> };
    for (const key of ['status_builtin', 'builtin_badge', 'builtin_hint', 'builtin_notice']) {
      expect(typeof messages.plugin_management[key]).toBe('string');
    }
  });

  test('every status has a tone and a label key that resolves in English', () => {
    const statuses: PluginRowStatus[] = [
      'builtin',
      'active',
      'disabled',
      'paused',
      'notRegistered',
      'inactive',
      'applying',
      'removing',
    ];
    const messages = JSON.parse(
      readFileSync(new URL('../src/i18n/locales/en.json', import.meta.url), 'utf8')
    ) as { plugin_management: Record<string, unknown> };
    for (const status of statuses) {
      expect(PLUGIN_STATUS_TONE[status]).toBeDefined();
      const [, key] = PLUGIN_STATUS_LABEL_KEY[status].split('.');
      expect(typeof messages.plugin_management[key]).toBe('string');
    }
  });
});

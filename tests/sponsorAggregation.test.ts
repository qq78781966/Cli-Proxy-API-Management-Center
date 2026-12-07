import { describe, expect, spyOn, test } from 'bun:test';
import { createInstance } from 'i18next';
import en from '@/i18n/locales/en.json';
import { normalizeConfigResponse } from '@/services/api/transformers';
import {
  APIKEY_FUN_CODEX_BASE_URL,
  APIKEY_FUN_ANTHROPIC_BASE_URL,
} from '@/features/providers/sponsor';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { apiClient } from '@/services/api/client';
import { providersApi } from '@/services/api/providers';
import {
  buildProviderGroups,
  useProviderWorkbench,
} from '@/features/providers/useProviderWorkbench';
import { prepareSponsorWrite, buildSponsorBundle } from '@/features/providers/sponsorBundle';
import { apiKeyFunToResource } from '@/features/providers/adapters';
import { PROVIDER_BRAND_ORDER } from '@/features/providers/descriptors';

import { getSponsorAggregationConflict } from '../src/features/providers/sponsorDefinitions';
import type { SponsorProviderRaw } from '../src/features/providers/types';

const emptyRaw = (): SponsorProviderRaw => ({
  openai: [],
  claude: [],
  codex: [],
  gemini: [],
});

describe('sponsor aggregation safety', () => {
  test('detects multiple configs for one protocol', () => {
    const raw = emptyRaw();
    raw.codex = [
      { index: 0, config: { apiKey: 'first' } },
      { index: 1, config: { apiKey: 'second' } },
    ];

    expect(getSponsorAggregationConflict(raw)).toBe('multiple-configs');
  });

  test('detects multiple OpenAI API keys in one config', () => {
    const raw = emptyRaw();
    raw.openai = [
      {
        index: 0,
        config: {
          name: 'Sponsor',
          baseUrl: 'https://example.com/v1',
          apiKeyEntries: [{ apiKey: 'first' }, { apiKey: 'second' }],
        },
      },
    ];

    expect(getSponsorAggregationConflict(raw)).toBe('multiple-openai-keys');
  });

  test('allows the supported one-config-per-protocol shape', () => {
    const raw = emptyRaw();
    raw.codex = [{ index: 0, config: { apiKey: 'codex' } }];
    raw.openai = [
      {
        index: 0,
        config: {
          name: 'Sponsor',
          baseUrl: 'https://example.com/v1',
          apiKeyEntries: [{ apiKey: 'openai' }],
        },
      },
    ];

    expect(getSponsorAggregationConflict(raw)).toBeNull();
  });
});

const sponsorConfig = (codexKeys: string[][]) =>
  normalizeConfigResponse({
    'api-keys': {
      codex: codexKeys.map((keys) => ({
        'base-url': APIKEY_FUN_CODEX_BASE_URL,
        keys: keys.map((key) => ({ 'api-key': key })),
      })),
      claude: [
        { 'base-url': APIKEY_FUN_ANTHROPIC_BASE_URL, keys: [{ 'api-key': 'claude-fixture' }] },
      ],
    },
  });

const i18n = createInstance();
await i18n.init({ lng: 'en', resources: { en: { translation: en } } });

describe('sponsor write preflight', () => {
  // Sponsor brands no longer appear in the Codex-only console, but the preflight
  // still guards the write path, so keep it covered directly.
  test('rejects submissions containing an ambiguous protocol, including mixed submissions', () => {
    const config = sponsorConfig([['first'], ['second']]);
    expect(() => prepareSponsorWrite('apikeyFun', config, [{ protocol: 'codex' }], i18n.t)).toThrow(
      'Multiple groups match'
    );
    expect(() =>
      prepareSponsorWrite(
        'apikeyFun',
        config,
        [{ protocol: 'claude' }, { protocol: 'codex' }],
        i18n.t
      )
    ).toThrow(en.providersPage.sponsor.protocols.codexResponses);
    // A different protocol can still be added; ambiguous native groups are not mutation targets.
    const raw = prepareSponsorWrite(
      'apikeyFun',
      config,
      [{ protocol: 'openai' }, { protocol: 'claude' }],
      i18n.t
    );
    expect(raw.codex).toEqual([]);
    expect(raw.claude).toHaveLength(1);
    expect(raw.openai).toEqual([]);
  });

  test('counts only eligible singleton groups, not keys from native connection pools', () => {
    const entries = [{ protocol: 'codex' }] as const;
    const pool = ['pooled-a', 'pooled-b'];
    expect(prepareSponsorWrite('apikeyFun', sponsorConfig([pool]), entries, i18n.t).codex).toEqual(
      []
    );
    const raw = prepareSponsorWrite(
      'apikeyFun',
      sponsorConfig([pool, ['singleton']]),
      entries,
      i18n.t
    );
    expect(raw.codex.map(({ config }) => config.apiKey)).toEqual(['singleton']);
  });

  test('no sponsor brand is rendered as a workbench tab any more', () => {
    // The groups still carry the sponsor bundle (the write path needs it), but
    // the console only renders brands listed in PROVIDER_BRAND_ORDER.
    const groups = buildProviderGroups(sponsorConfig([['codex-fixture']]));
    const sponsorGroup = groups.find((group) => group.id === 'apikeyFun');
    expect(sponsorGroup).toBeDefined();
    expect(sponsorGroup!.resources).toHaveLength(1);
    expect(PROVIDER_BRAND_ORDER).not.toContain('apikeyFun');
    expect(PROVIDER_BRAND_ORDER).toEqual(['codex']);
  });
});

test.each(['save', 'delete', 'toggle'] as const)(
  'sponsor %s stops before the next protocol when the connection revision changes',
  async (operation) => {
    let workbench!: ReturnType<typeof useProviderWorkbench>;
    function Harness() {
      workbench = useProviderWorkbench();
      return null;
    }
    renderToStaticMarkup(createElement(Harness));
    // The sponsor brand no longer appears in the workbench, so build its resource
    // from the adapters directly to keep covering the multi-protocol write path.
    const resource = apiKeyFunToResource(
      buildSponsorBundle('apikeyFun', sponsorConfig([['codex-fixture']]))
    );
    if (!resource) throw new Error('expected an apikeyFun resource');
    const form = {
      apiKey: 'fixture',
      name: '',
      baseUrl: '',
      prefix: '',
      proxyUrl: '',
      disabled: false,
      models: [],
      headers: [],
      excludedModelsText: '',
    };
    let revision = 1;
    const session = spyOn(apiClient, 'getConnectionRevision').mockImplementation(() => revision);
    const [first, second] = (
      {
        save: ['createCodexConfig', 'createClaudeConfig'],
        delete: ['deleteCodexConfig', 'deleteClaudeConfig'],
        toggle: ['updateCodexConfig', 'updateClaudeConfig'],
      } as const
    )[operation];
    const firstWrite = spyOn(providersApi, first).mockImplementation(async () => {
      revision++;
      return { groups: [], groupIndex: 0, group: {} };
    });
    const nextWrite = spyOn(providersApi, second).mockRejectedValue(new Error('unexpected write'));
    try {
      const action =
        operation === 'save'
          ? workbench.createProvider('apikeyFun', {
              ...form,
              sponsorKeyEntries: [
                { ...form, protocol: 'codex' },
                { ...form, protocol: 'claude' },
              ],
            })
          : operation === 'delete'
            ? workbench.deleteProvider(resource)
            : workbench.toggleDisabled(resource, true);
      await expect(action).rejects.toMatchObject({ name: 'AbortError' });
      expect(firstWrite).toHaveBeenCalledTimes(1);
      expect(nextWrite).not.toHaveBeenCalled();
    } finally {
      session.mockRestore();
      firstWrite.mockRestore();
      nextWrite.mockRestore();
    }
  }
);

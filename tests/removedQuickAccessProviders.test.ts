import { describe, expect, test } from 'bun:test';
import { PROVIDER_BRAND_ORDER } from '../src/features/providers/descriptors';
import { buildProviderGroups } from '../src/features/providers/useProviderWorkbench';
import type { Config } from '../src/types';

const retiredEndpoints = [
  ['code0', 'https://code0.ai'],
  ['claudeApi', 'https://gw.claudeapi.com'],
] as const;

describe('retired quick-access providers', () => {
  for (const [name, baseUrl] of retiredEndpoints) {
    test(`keeps ${baseUrl} configs intact while hiding them from the Codex-only console`, () => {
      const key = {
        apiKey: 'test-retired-key',
        baseUrl,
        excludedModels: ['*', 'excluded-model'],
        fingerprintProfile: 'claude-code-cli',
      };
      const openai = {
        name,
        baseUrl: `${baseUrl}/v1`,
        apiKeyEntries: [{ apiKey: 'test-retired-key' }],
        sourceIndex: 7,
        disabled: true,
      };
      const config: Config = {
        geminiApiKeys: [key],
        codexApiKeys: [key],
        claudeApiKeys: [key],
        openaiCompatibility: [openai],
      };
      const groups = buildProviderGroups(config);

      // buildProviderGroups maps every accepted brand so a save never drops rows
      // the backend still stores; PROVIDER_BRAND_ORDER is what the UI renders.
      for (const brand of ['gemini', 'codex', 'claude', 'openaiCompatibility']) {
        const resources = groups.find((group) => group.id === brand)!.resources;
        expect(resources).toHaveLength(1);
        const resource = resources[0];
        expect(resource.brand).toBe(brand);
        expect(resource.disabled).toBe(true);
        expect(resource.raw).toBe(brand === 'openaiCompatibility' ? openai : key);
        expect(resource.selector).toEqual(
          brand === 'openaiCompatibility'
            ? { brand, name, index: 7 }
            : { brand, apiKey: key.apiKey, baseUrl, index: 0 }
        );
        if (brand === 'claude') expect(resource.flags.claudeCodeCliProfile).toBe(true);
      }
      expect(groups.flatMap((group) => group.resources)).toHaveLength(4);
      expect(PROVIDER_BRAND_ORDER).toEqual(['codex']);
    });
  }
});

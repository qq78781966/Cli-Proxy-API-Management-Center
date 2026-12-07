// The Codex-only console no longer exposes a provider workbench: the sidebar item, the
// dashboard entries and the page route are gone, while old links still land somewhere real.
// The providers feature itself stays because the credential pages share its editors.

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { DashboardPage } from '../src/features/dashboard/DashboardPage';

const read = (path: string) => readFileSync(path, 'utf8');

const renderDashboard = () =>
  renderToStaticMarkup(createElement(MemoryRouter, null, createElement(DashboardPage)));

describe('removed provider workbench entry', () => {
  test('the dashboard links nowhere to /ai-providers', () => {
    const html = renderDashboard();
    expect(html).not.toContain('/ai-providers');
    // The primary action and the first call-to-action card both open the credential page.
    expect(html).toContain('href="/auth-files"');
  });

  test('the sidebar no longer lists the page', () => {
    const layout = read('src/components/layout/MainLayout.tsx');
    expect(layout).not.toContain("path: '/ai-providers'");
    expect(layout).not.toContain('nav.ai_providers');
    // The rest of the gateway group is untouched.
    for (const path of ['/auth-files', '/oauth', '/routing']) {
      expect(layout).toContain(`path: '${path}'`);
    }
  });

  test('old links redirect to the credential page instead of dead-ending', () => {
    const routes = read('src/router/MainRoutes.tsx');
    expect(routes).not.toContain('<ProvidersWorkbenchPage />');
    for (const path of ['/ai-providers', '/ai-providers/*', '/quick-start', '/quick-start/*']) {
      expect(routes).toContain(`{ path: '${path}', element: <Navigate to="/auth-files" replace /> }`);
    }
    // The dashboard stays the root page.
    expect(routes).toContain("{ path: '/', element: <DashboardPage /> }");
  });

  test('every locale drops the nav label so the parity check stays exact', () => {
    for (const locale of ['en', 'zh-CN', 'zh-TW', 'ru', 'vi', 'ko', 'tr']) {
      const messages = JSON.parse(read(`src/i18n/locales/${locale}.json`));
      expect(messages.nav.ai_providers).toBeUndefined();
      expect(messages.nav_meta.ai_providers).toBeUndefined();
      // The credential page keeps its label in every language.
      expect(messages.nav.auth_files).toBeTruthy();
    }
  });

  test('the workbench page stays on disk for the shared provider editors', () => {
    const page = read('src/features/providers/ProvidersWorkbenchPage.tsx');
    expect(page).toContain('export function ProvidersWorkbenchPage');
  });
});

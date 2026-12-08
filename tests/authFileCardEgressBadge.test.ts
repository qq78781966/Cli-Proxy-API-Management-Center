// 卡片元信息行的回归：出口代理徽标只显示脱敏地址，优先级 0/缺失走「默认」弱化态。
// bun 把 CSS Module 解析成路径字符串，类名全是 undefined，所以这里只断言文案与 title。
// AuthFileQuotaSection 在模块初始化时 bindQuotaClasses 会因上面这一点抛错，先换成空组件。

import { afterAll, beforeAll, describe, expect, mock, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import type { AuthFileItem } from '@/types';

mock.module('@/features/authFiles/components/AuthFileQuotaSection', () => ({
  AuthFileQuotaSection: () => null,
}));

const { default: i18n } = await import('@/i18n');
const { AuthFileCard } = await import('@/features/authFiles/components/AuthFileCard');

const RAW_PROXY = 'socks5h://alice:s3cr3tPassw0rd@146.70.72.18:10016';

const file = (overrides: Partial<AuthFileItem> = {}): AuthFileItem => ({
  name: 'acct.json',
  type: 'codex',
  size: 1024,
  modified: 1767225600,
  successCount: 1,
  failureCount: 0,
  ...overrides,
});

// 只构造卡片真正读到的 props；回调一律空实现，静态渲染不会触发它们。
const render = (overrides: Partial<AuthFileItem> = {}) =>
  renderToStaticMarkup(
    createElement(
      I18nextProvider,
      { i18n },
      createElement(AuthFileCard, {
        file: file(overrides),
        compact: false,
        selected: false,
        resolvedTheme: 'light',
        disableControls: false,
        deleting: null,
        statusUpdating: {},
        manualRefreshing: {},
        cooldownResetting: {},
        quotaFilterType: null,
        statusBarCache: new Map(),
        onShowModels: () => {},
        onDownload: () => {},
        onManualRefresh: () => {},
        onCooldownReset: () => {},
        onOpenPrefixProxyEditor: () => {},
        onDelete: () => {},
        onToggleStatus: () => {},
        onToggleSelect: () => {},
      })
    )
  );

let originalLanguage = 'en';

beforeAll(async () => {
  originalLanguage = i18n.language;
  await i18n.changeLanguage('en');
});

afterAll(async () => {
  await i18n.changeLanguage(originalLanguage);
});

describe('auth file card egress proxy badge', () => {
  test('shows the masked egress address and never the credentials', () => {
    const markup = render({ proxyUrl: RAW_PROXY });

    expect(markup).toContain('146.70.72.18:10016');
    // 徽标正文省略 scheme，端口才不会被 26ch 的截断吃掉；完整脱敏地址放在 title 里。
    expect(markup).toContain('>***@146.70.72.18:10016<');
    expect(markup).toContain('socks5h://***@');
    // 密码与用户名都不能出现在标记里。
    expect(markup).not.toContain('s3cr3tPassw0rd');
    expect(markup).not.toContain('alice');
  });

  test('an empty or whitespace-only proxy falls back to the direct label', () => {
    for (const proxyUrl of ['', '   ']) {
      const markup = render({ proxyUrl });

      expect(markup).toContain('Direct');
      expect(markup).not.toContain('146.70.72.18:10016');
      expect(markup).not.toContain('socks5h://***@');
    }
  });
});

describe('auth file card priority badge', () => {
  test('priority 0 renders the default label instead of a bare zero', () => {
    const markup = render({ priority: 0 });

    expect(markup).toContain('Default');
  });

  test('a missing priority still renders the default label', () => {
    const markup = render({ priority: undefined });

    expect(markup).toContain('Default');
  });

  test('a negative priority is a real value, not the default tier', () => {
    const markup = render({ priority: -1 });

    expect(markup).toContain('-1');
    expect(markup).not.toContain('Default');
  });
});

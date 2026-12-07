import type { QuotaProviderType } from './providers/types';

/**
 * Every provider the quota layer knows how to classify, in canonical order.
 *
 * This is the data-layer contract: `classifyQuotaFiles` walks it so that any
 * credential the backend can report still lands in a bucket. Never trim it —
 * dropping an entry here makes those credentials silently disappear from the
 * page instead of just hiding a tab.
 */
export const QUOTA_TAB_ORDER: readonly QuotaProviderType[] = [
  'claude',
  'antigravity',
  'codex',
  'xai',
  'kimi',
  'devin',
  'copilot',
  'meta',
  'plugin',
];

/**
 * Providers the SubProDao console actually surfaces.
 *
 * UI-only: drives the tab strip. The data layer keeps classifying all of
 * `QUOTA_TAB_ORDER`, so a Codex-only product never drops rows it cannot
 * render — a plugin-advertised quota card still reaches the "all" tab.
 */
export const QUOTA_VISIBLE_PROVIDERS: readonly QuotaProviderType[] = ['codex'];

export type QuotaTabId = 'all' | QuotaProviderType;

/** 页级分页固定 20/页，同时把「刷新全部」的上游并发限制在 20。 */
export const QUOTA_PAGE_SIZE = 20;

/** 卡片排序：默认 = provider 分组序；soonest = 最快恢复优先。 */
export const QUOTA_SORT_MODES = ['default', 'soonest'] as const;

export type QuotaSortMode = (typeof QUOTA_SORT_MODES)[number];

/** Card layout (Even rows / Stacked / Compact), kept in localStorage across sessions. */
export const QUOTA_CARD_LAYOUT_KEY = 'quotaPage.cardLayout';

/** Column minimums and gaps for the Stacked and Compact layouts; Even rows uses `.grid`. */
export const QUOTA_STACKED_COLUMNS = { minColumnWidth: 340, gap: 16 } as const;
export const QUOTA_COMPACT_COLUMNS = { minColumnWidth: 260, gap: 10 } as const;

/** 与 useRevealGroup 的 GROUP_MAX_TOTAL 一致：卡片级联总预算 360ms。 */
export const CARD_ENTRANCE_BUDGET_MS = 360;

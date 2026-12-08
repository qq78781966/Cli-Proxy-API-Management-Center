import type { AuthFileItem } from '@/types';
import type { AuthFileFieldsPatch } from '@/services/api';
import { checkLoginProxyUrl, maskProxyUrl } from '@/features/oauth/loginProxy';

/** One distinct egress proxy already used by some credential, plus who uses it. */
export type ProxyPoolEntry = {
  /** Full `proxy_url`, used as the patch value. Never render this directly. */
  url: string;
  /** Masked endpoint shown to the operator, e.g. `socks5h://***@1.2.3.4:10016`. */
  label: string;
  /** Names of the credentials currently using this proxy. */
  members: string[];
};

/**
 * Collects the egress proxies already in use so the operator can re-apply one
 * instead of retyping a `socks5h://user:pass@host:port` string for every new
 * credential. Ordered by member count, then by URL, so the most shared pool
 * entry comes first and the list is stable between renders.
 */
export function buildProxyPool(files: AuthFileItem[]): ProxyPoolEntry[] {
  const byUrl = new Map<string, string[]>();
  for (const file of files) {
    const url = (file.proxyUrl ?? '').trim();
    if (!url) continue;
    const members = byUrl.get(url);
    if (members) members.push(file.name);
    else byUrl.set(url, [file.name]);
  }
  return [...byUrl.entries()]
    .map(([url, members]) => ({ url, label: maskProxyUrl(url), members }))
    .sort((a, b) => b.members.length - a.members.length || a.url.localeCompare(b.url));
}

/**
 * Highest priority currently in use, so "pin to top" can pick `max + 1`.
 *
 * CPA sorts descending (`conductor_continuity.go`), so a larger number wins.
 * Missing or non-integer values are treated as unset and ignored; `0` is a real
 * stored value only in the sense that the backend deletes the attribute, so it
 * contributes nothing here.
 */
export function highestPriority(files: AuthFileItem[]): number {
  let highest = 0;
  for (const file of files) {
    const value = file.priority;
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    if (value > highest) highest = value;
  }
  return highest;
}

/** Priority that puts the selection above every credential currently in use. */
export function pinPriority(files: AuthFileItem[]): number {
  return highestPriority(files) + 1;
}

export type BatchProxyCheck =
  { kind: 'unchanged' } | { kind: 'clear' } | { kind: 'invalid' } | { kind: 'valid'; url: string };

/**
 * Validates the proxy field of the batch editor with the same rules the backend
 * applies (`validateOAuthSessionProxyURL`), so an invalid value never reaches a
 * fan-out of N requests that would each fail.
 *
 * An untouched field is `unchanged`, which means "do not include proxy_url in
 * the patch at all" — distinct from `clear`, which deletes the per-credential
 * proxy and falls back to the global setting.
 */
export function checkBatchProxy(raw: string): BatchProxyCheck {
  const trimmed = raw.trim();
  if (!trimmed) return { kind: 'unchanged' };
  if (trimmed.toLowerCase() === 'direct') return { kind: 'clear' };
  const check = checkLoginProxyUrl(trimmed);
  if (check.kind === 'valid') return { kind: 'valid', url: check.url };
  if (check.kind === 'empty') return { kind: 'unchanged' };
  return { kind: 'invalid' };
}

export type BatchFieldPlan = {
  /** Fields to PATCH onto every selected credential. Empty means nothing to do. */
  fields: AuthFileFieldsPatch;
  /** Optimistic list update mirroring `fields`. */
  optimistic: (file: AuthFileItem) => AuthFileItem;
};

/**
 * Turns the batch editor state into one patch plus the matching optimistic list
 * update, so the UI never shows a value the patch did not actually write.
 *
 * `proxyInput === undefined` leaves `proxy_url` alone; `''` clears it.
 * `priorityInput === undefined` leaves `priority` alone; `null` clears it.
 */
export function buildBatchFieldPlan(input: {
  proxyInput?: string;
  priorityInput?: number | null;
}): BatchFieldPlan {
  const fields: AuthFileFieldsPatch = {};
  const proxyCheck =
    input.proxyInput === undefined
      ? ({ kind: 'unchanged' } as const)
      : checkBatchProxy(input.proxyInput);

  if (proxyCheck.kind === 'clear') {
    fields.proxy_url = '';
  } else if (proxyCheck.kind === 'valid') {
    fields.proxy_url = proxyCheck.url;
  }

  if (input.priorityInput === null) {
    // The backend deletes the priority attribute when it receives 0.
    fields.priority = 0;
  } else if (typeof input.priorityInput === 'number' && Number.isFinite(input.priorityInput)) {
    fields.priority = Math.trunc(input.priorityInput);
  }

  const nextProxy =
    proxyCheck.kind === 'clear'
      ? undefined
      : proxyCheck.kind === 'valid'
        ? proxyCheck.url
        : undefined;
  const patchProxy = proxyCheck.kind !== 'unchanged';
  const patchPriority = fields.priority !== undefined;
  const nextPriority = fields.priority;

  const optimistic = (file: AuthFileItem): AuthFileItem => {
    if (!patchProxy && !patchPriority) return file;
    const next = { ...file };
    if (patchProxy) next.proxyUrl = nextProxy;
    if (patchPriority) next.priority = nextPriority === 0 ? undefined : nextPriority;
    return next;
  };

  return { fields, optimistic };
}

/** True when the plan would write nothing, so the apply button can stay disabled. */
export function isBatchFieldPlanEmpty(plan: BatchFieldPlan): boolean {
  return Object.keys(plan.fields).length === 0;
}

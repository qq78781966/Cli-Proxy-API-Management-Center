import { describe, expect, test } from 'bun:test';
import {
  buildBatchFieldPlan,
  buildProxyPool,
  checkBatchProxy,
  highestPriority,
  isBatchFieldPlanEmpty,
  pinPriority,
} from '@/features/authFiles/batchFieldPlan';
import type { AuthFileItem } from '@/types/authFile';

const file = (overrides: Partial<AuthFileItem>): AuthFileItem =>
  ({
    name: 'a.json',
    ...overrides,
  }) as AuthFileItem;

describe('proxy pool', () => {
  test('groups credentials by exit and ranks the most shared first', () => {
    const pool = buildProxyPool([
      file({ name: 'a.json', proxyUrl: 'socks5h://u:p@146.70.72.18:10016' }),
      file({ name: 'b.json', proxyUrl: 'socks5h://u:p@146.70.72.18:10016' }),
      file({ name: 'c.json', proxyUrl: 'socks5h://u:p@146.70.72.18:10049' }),
      file({ name: 'd.json' }),
    ]);

    expect(pool.length).toBe(2);
    expect(pool[0].url).toBe('socks5h://u:p@146.70.72.18:10016');
    expect(pool[0].members).toEqual(['a.json', 'b.json']);
    expect(pool[1].members).toEqual(['c.json']);
  });

  test('labels are masked so the proxy password never reaches the UI', () => {
    const pool = buildProxyPool([
      file({ name: 'a.json', proxyUrl: 'socks5h://user:sup3rs3cret@146.70.72.18:10016' }),
    ]);
    expect(pool[0].label).toContain('146.70.72.18:10016');
    expect(pool[0].label).not.toContain('sup3rs3cret');
    expect(pool[0].label).not.toContain('user');
  });

  test('a blank or whitespace proxy is not a pool entry', () => {
    expect(buildProxyPool([file({ proxyUrl: '' }), file({ proxyUrl: '   ' })])).toEqual([]);
  });
});

describe('pin to top', () => {
  test('picks one above the highest priority in use', () => {
    expect(highestPriority([file({ priority: 0 }), file({ priority: 7 })])).toBe(7);
    expect(pinPriority([file({ priority: 0 }), file({ priority: 7 })])).toBe(8);
  });

  test('an empty list still yields a usable priority', () => {
    expect(pinPriority([])).toBe(1);
  });

  test('ignores unset and non-integer priorities', () => {
    expect(highestPriority([file({}), file({ priority: Number.NaN })])).toBe(0);
  });
});

describe('batch proxy validation', () => {
  test('an untouched field means "do not patch proxy_url"', () => {
    expect(checkBatchProxy('')).toEqual({ kind: 'unchanged' });
    expect(checkBatchProxy('   ')).toEqual({ kind: 'unchanged' });
  });

  test('direct is the clear signal, not a URL to dial', () => {
    expect(checkBatchProxy('direct')).toEqual({ kind: 'clear' });
    expect(checkBatchProxy('  DIRECT  ')).toEqual({ kind: 'clear' });
  });

  test('accepts the schemes the backend accepts', () => {
    expect(checkBatchProxy('socks5h://u:p@146.70.72.18:10016')).toEqual({
      kind: 'valid',
      url: 'socks5h://u:p@146.70.72.18:10016',
    });
    expect(checkBatchProxy('http://127.0.0.1:8080').kind).toBe('valid');
  });

  test('rejects a socks5 proxy without an explicit port, like the backend does', () => {
    expect(checkBatchProxy('socks5h://146.70.72.18').kind).toBe('invalid');
    expect(checkBatchProxy('ftp://146.70.72.18:10016').kind).toBe('invalid');
  });
});

describe('batch field plan', () => {
  test('an untouched editor writes nothing', () => {
    const plan = buildBatchFieldPlan({});
    expect(isBatchFieldPlanEmpty(plan)).toBe(true);
  });

  test('only the changed field lands in the patch', () => {
    const plan = buildBatchFieldPlan({ priorityInput: 42 });
    expect(plan.fields).toEqual({ priority: 42 });
    expect(isBatchFieldPlanEmpty(plan)).toBe(false);
  });

  test('clearing the proxy sends an empty string, which the backend turns into a delete', () => {
    const plan = buildBatchFieldPlan({ proxyInput: 'direct' });
    expect(plan.fields).toEqual({ proxy_url: '' });
    const optimistic = plan.optimistic(file({ proxyUrl: 'socks5h://u:p@h:1' }));
    expect(optimistic.proxyUrl).toBeUndefined();
  });

  test('priority 0 clears the explicit priority and the optimistic copy drops it', () => {
    const plan = buildBatchFieldPlan({ priorityInput: 0 });
    expect(plan.fields).toEqual({ priority: 0 });
    expect(plan.optimistic(file({ priority: 5 })).priority).toBeUndefined();
  });

  test('the optimistic copy mirrors exactly what the patch writes', () => {
    const plan = buildBatchFieldPlan({
      proxyInput: 'socks5h://u:p@146.70.72.18:10049',
      priorityInput: 3,
    });
    const next = plan.optimistic(file({ name: 'a.json', proxyUrl: 'socks5h://old:1', priority: 1 }));
    expect(next.proxyUrl).toBe('socks5h://u:p@146.70.72.18:10049');
    expect(next.priority).toBe(3);
  });

  test('an invalid proxy never produces a writable plan', () => {
    const plan = buildBatchFieldPlan({ proxyInput: 'socks5h://146.70.72.18' });
    expect(isBatchFieldPlanEmpty(plan)).toBe(true);
  });
});

import { describe, expect, test } from 'bun:test';
import type { TFunction } from 'i18next';
import {
  batchPatchAuthFileFields,
  createAuthFileFieldPending,
  type AuthFileFieldDeps,
  type AuthFileFieldFailure,
} from '@/features/authFiles/fieldActions';
import type { AuthFileItem } from '@/types';

type Request = {
  name: string;
  fields: Record<string, unknown>;
  resolve: () => void;
  reject: (error: Error) => void;
};

function harness(files: AuthFileItem[]) {
  let current = files.map((file) => ({ ...file }));
  let revision = 1;
  const notifications: Array<{ message: string; type: string }> = [];
  let updating: Record<string, boolean> = {};
  let batchUpdating = false;
  const requests: Request[] = [];
  const pending = createAuthFileFieldPending();
  let failures: AuthFileFieldFailure[] = [];

  const deps: AuthFileFieldDeps = {
    patchFields: (name, fields) =>
      new Promise((resolve, reject) =>
        requests.push({ name, fields: fields as Record<string, unknown>, resolve, reject })
      ),
    getConnectionRevision: () => revision,
    setFiles: (update) => {
      current = typeof update === 'function' ? update(current) : update;
    },
    setFieldsUpdating: (update) => {
      updating = typeof update === 'function' ? update(updating) : update;
    },
    setBatchFieldsUpdating: (value) => {
      batchUpdating = value;
    },
    invalidateInFlightLoads: () => {},
    showNotification: (message, type) => {
      notifications.push({ message, type });
    },
    t: ((key: string, options?: Record<string, unknown>) =>
      options ? `${key}:${JSON.stringify(options)}` : key) as TFunction,
  };

  return {
    run: (names: string[], fields: Record<string, unknown>, optimistic?: (f: AuthFileItem) => AuthFileItem) =>
      batchPatchAuthFileFields(
        deps,
        pending,
        files,
        names,
        fields,
        optimistic ?? ((file) => file),
        (list) => {
          failures = list;
        }
      ),
    requests,
    notifications,
    get files() {
      return current;
    },
    get updating() {
      return updating;
    },
    get batchUpdating() {
      return batchUpdating;
    },
    get failures() {
      return failures;
    },
    bumpRevision: () => {
      revision += 1;
    },
  };
}

const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};

describe('batchPatchAuthFileFields', () => {
  test('patches every selected credential with the same field value', async () => {
    const h = harness([
      { name: 'a.json', authIndex: 'a' },
      { name: 'b.json', authIndex: 'b' },
      { name: 'c.json', authIndex: 'c' },
    ]);

    const done = h.run(['a.json', 'b.json'], { proxy_url: 'socks5h://p@h:1' });
    await flush();
    expect(h.requests.map((r) => r.name).sort()).toEqual(['a.json', 'b.json']);
    expect(h.requests.every((r) => r.fields.proxy_url === 'socks5h://p@h:1')).toBe(true);

    h.requests.forEach((r) => r.resolve());
    await done;

    expect(h.notifications).toHaveLength(1);
    expect(h.notifications[0].type).toBe('success');
    expect(h.notifications[0].message).toContain('auth_files.batch_fields_success');
    expect(h.batchUpdating).toBe(false);
    expect(h.updating).toEqual({});
  });

  test('reverts only the failed credential and reports it by name', async () => {
    const h = harness([
      { name: 'a.json', authIndex: 'a', proxyUrl: undefined },
      { name: 'b.json', authIndex: 'b', proxyUrl: undefined },
    ]);

    const done = h.run(['a.json', 'b.json'], { proxy_url: 'socks5h://p@h:1' }, (file) => ({
      ...file,
      proxyUrl: 'socks5h://p@h:1',
    }));
    await flush();

    // Optimistic update lands before the requests settle.
    expect(h.files.every((f) => f.proxyUrl === 'socks5h://p@h:1')).toBe(true);

    h.requests.find((r) => r.name === 'a.json')!.resolve();
    h.requests.find((r) => r.name === 'b.json')!.reject(new Error('invalid proxy_url'));
    await done;

    const a = h.files.find((f) => f.name === 'a.json')!;
    const b = h.files.find((f) => f.name === 'b.json')!;
    expect(a.proxyUrl).toBe('socks5h://p@h:1');
    expect(b.proxyUrl).toBeUndefined();

    expect(h.notifications[0].type).toBe('warning');
    expect(h.notifications[0].message).toContain('auth_files.batch_fields_partial');
    // The operator must learn which file failed, not just how many.
    expect(h.failures).toHaveLength(1);
    expect(h.failures[0].name).toBe('b.json');
    expect(h.failures[0].message).toBe('invalid proxy_url');
  });

  test('keeps the batch guard closed while a batch is in flight', async () => {
    const h = harness([{ name: 'a.json', authIndex: 'a' }]);
    const done = h.run(['a.json'], { priority: 5 });
    await flush();
    expect(h.batchUpdating).toBe(true);

    // A second batch started before the first settles must be a no-op.
    await h.run(['a.json'], { priority: 9 });
    expect(h.requests).toHaveLength(1);

    h.requests[0].resolve();
    await done;
    expect(h.batchUpdating).toBe(false);
  });

  test('does not touch the list after the connection changed', async () => {
    const h = harness([
      { name: 'a.json', authIndex: 'a', priority: 1 },
      { name: 'b.json', authIndex: 'b', priority: 2 },
    ]);
    const done = h.run(['a.json', 'b.json'], { priority: 7 }, (file) => ({
      ...file,
      priority: 7,
    }));
    await flush();
    h.bumpRevision();
    h.requests.forEach((r) => r.resolve());
    await done;
    // Nothing was written to a list that now belongs to another connection.
    expect(h.notifications).toHaveLength(0);
  });

  test('ignores names that are not in the current list', async () => {
    const h = harness([{ name: 'a.json', authIndex: 'a' }]);
    await h.run(['missing.json'], { priority: 3 });
    expect(h.requests).toHaveLength(0);
    expect(h.notifications).toHaveLength(0);
  });
});

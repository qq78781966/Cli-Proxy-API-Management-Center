import type { Dispatch, SetStateAction } from 'react';
import type { TFunction } from 'i18next';
import type { AuthFileItem, NotificationType } from '@/types';
import type { AuthFileFieldsPatch } from '@/services/api';
import { getAuthFileRefreshKey } from './manualRefresh';

/** Pending field writes, scoped to the connection revision that started them. */
export type AuthFileFieldPending = {
  revision: number;
  keys: Set<string>;
  batch: boolean;
};

export type AuthFileFieldDeps = {
  patchFields: (name: string, fields: AuthFileFieldsPatch) => Promise<unknown>;
  getConnectionRevision: () => number;
  setFiles: Dispatch<SetStateAction<AuthFileItem[]>>;
  setFieldsUpdating: Dispatch<SetStateAction<Record<string, boolean>>>;
  setBatchFieldsUpdating: (updating: boolean) => void;
  invalidateInFlightLoads: () => void;
  showNotification: (message: string, type: NotificationType) => void;
  t: TFunction;
};

export const createAuthFileFieldPending = (): AuthFileFieldPending => ({
  revision: -1,
  keys: new Set(),
  batch: false,
});

const authIndexOf = (file: AuthFileItem) => String(file.authIndex ?? '').trim() || undefined;

/** A new connection drops pending markers left by requests of the previous one. */
function adoptRevision(pending: AuthFileFieldPending, deps: AuthFileFieldDeps): number {
  const revision = deps.getConnectionRevision();
  if (pending.revision !== revision) {
    pending.revision = revision;
    pending.keys = new Set();
    pending.batch = false;
    deps.setBatchFieldsUpdating(false);
    deps.setFieldsUpdating({});
  }
  return revision;
}

/**
 * One failed credential in a batch, surfaced so the operator knows which file to
 * fix instead of only being told "2 failed".
 */
export type AuthFileFieldFailure = { name: string; message: string };

const errorMessageOf = (reason: unknown): string => {
  if (reason instanceof Error) return reason.message;
  if (typeof reason === 'string') return reason;
  return '';
};

/**
 * Applies one field patch to every selected credential.
 *
 * The backend exposes only a single-file `PATCH /credentials/fields`, so this
 * fans out one request per file with `Promise.allSettled`. Optimistic updates
 * are applied up front and reverted per file when its own request fails, which
 * keeps a partial failure visible instead of silently reverting everything.
 *
 * `onFailures` receives the per-file failures; callers render them as a list so
 * a batch of 20 is not reduced to an opaque count.
 */
export async function batchPatchAuthFileFields(
  deps: AuthFileFieldDeps,
  pending: AuthFileFieldPending,
  files: AuthFileItem[],
  names: string[],
  fields: AuthFileFieldsPatch,
  optimistic: (file: AuthFileItem) => AuthFileItem,
  onFailures?: (failures: AuthFileFieldFailure[]) => void
): Promise<void> {
  const revision = adoptRevision(pending, deps);
  const isCurrent = () => revision === deps.getConnectionRevision();
  if (pending.batch) return;

  const uniqueNames = new Set(names);
  const targets = new Map(
    files
      .filter((file) => uniqueNames.has(file.name))
      .map((file) => [getAuthFileRefreshKey(file), file])
  );
  if ([...targets.keys()].some((key) => pending.keys.has(key))) return;

  const original = new Map([...targets].map(([key, file]) => [key, file]));
  const targetKeys = Array.from(targets.keys());
  if (targetKeys.length === 0) return;
  const targetKeySet = new Set(targetKeys);

  pending.batch = true;
  targetKeys.forEach((key) => pending.keys.add(key));
  deps.setBatchFieldsUpdating(true);
  deps.invalidateInFlightLoads();
  deps.setFieldsUpdating((prev) => {
    const next = { ...prev };
    targetKeys.forEach((key) => {
      next[key] = true;
    });
    return next;
  });
  deps.setFiles((prev) =>
    prev.map((file) =>
      targetKeySet.has(getAuthFileRefreshKey(file)) ? optimistic(file) : file
    )
  );

  try {
    const results = await Promise.allSettled(
      targetKeys.map((key) => {
        const file = targets.get(key)!;
        return deps.patchFields(file.name, fields);
      })
    );
    if (!isCurrent()) return;
    deps.invalidateInFlightLoads();

    const failures: AuthFileFieldFailure[] = [];
    const failedKeys = new Set<string>();
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') return;
      const key = targetKeys[index];
      failedKeys.add(key);
      failures.push({
        name: original.get(key)?.name ?? key,
        message: errorMessageOf(result.reason),
      });
    });

    if (failedKeys.size > 0) {
      deps.setFiles((prev) =>
        !isCurrent()
          ? prev
          : prev.map((file) => {
              const key = getAuthFileRefreshKey(file);
              return failedKeys.has(key) ? original.get(key)! : file;
            })
      );
    }

    const successCount = targetKeys.length - failedKeys.size;
    if (failures.length === 0) {
      deps.showNotification(
        deps.t('auth_files.batch_fields_success', { count: successCount }),
        'success'
      );
    } else {
      deps.showNotification(
        deps.t('auth_files.batch_fields_partial', {
          success: successCount,
          failed: failures.length,
        }),
        'warning'
      );
      onFailures?.(failures);
    }

    if (failedKeys.size === 0) deps.setFiles((prev) => prev);
  } finally {
    if (isCurrent()) {
      pending.batch = false;
      targetKeys.forEach((key) => pending.keys.delete(key));
      deps.setBatchFieldsUpdating(false);
      deps.setFieldsUpdating((prev) => {
        if (!isCurrent()) return prev;
        const next = { ...prev };
        targetKeys.forEach((key) => {
          delete next[key];
        });
        return next;
      });
    }
  }
}

/** Re-exported so callers building patches do not import the API module directly. */
export type { AuthFileFieldsPatch };
export { authIndexOf };

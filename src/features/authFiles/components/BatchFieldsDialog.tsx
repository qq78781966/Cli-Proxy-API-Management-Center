import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import {
  buildBatchFieldPlan,
  buildProxyPool,
  checkBatchProxy,
  isBatchFieldPlanEmpty,
  pinPriority,
} from '@/features/authFiles/batchFieldPlan';
import type { AuthFileFieldsPatch } from '@/services/api';
import type { AuthFileItem } from '@/types';
import styles from './BatchFieldsDialog.module.scss';

type ProxyMode = 'unchanged' | 'set' | 'clear';
type PriorityMode = 'unchanged' | 'set' | 'pin';

export type BatchFieldsDialogProps = {
  open: boolean;
  /** Credentials the operator selected; used for the pool and the pin target. */
  files: AuthFileItem[];
  selectedNames: string[];
  busy: boolean;
  onClose: () => void;
  onApply: (fields: AuthFileFieldsPatch, optimistic: (file: AuthFileItem) => AuthFileItem) => void;
};

/**
 * Batch editor for the two credential fields that had no bulk surface at all:
 * the egress proxy and the priority. The backend only accepts a single-file
 * `PATCH /credentials/fields`, so applying here fans out one request per
 * selected credential; this dialog only builds the plan.
 *
 * Every field is opt-in ("unchanged" by default) because "empty" is a meaningful
 * value for both: an empty proxy falls back to the global setting and priority 0
 * deletes the attribute.
 */
export function BatchFieldsDialog({
  open,
  files,
  selectedNames,
  busy,
  onClose,
  onApply,
}: BatchFieldsDialogProps) {
  const { t } = useTranslation();
  const [proxyMode, setProxyMode] = useState<ProxyMode>('unchanged');
  const [proxyInput, setProxyInput] = useState('');
  const [priorityMode, setPriorityMode] = useState<PriorityMode>('unchanged');
  const [priorityInput, setPriorityInput] = useState('');

  const pool = useMemo(() => buildProxyPool(files), [files]);
  const pinTarget = useMemo(() => pinPriority(files), [files]);

  const proxyCheck = checkBatchProxy(proxyInput);
  const proxyInvalid = proxyMode === 'set' && proxyCheck.kind === 'invalid';
  const priorityNumber =
    priorityMode === 'set' && priorityInput.trim() !== ''
      ? Number(priorityInput.trim())
      : undefined;
  const priorityInvalid =
    priorityMode === 'set' &&
    (priorityInput.trim() === '' || !Number.isFinite(priorityNumber as number));

  const plan = buildBatchFieldPlan({
    proxyInput:
      proxyMode === 'unchanged' ? undefined : proxyMode === 'clear' ? 'direct' : proxyInput,
    priorityInput:
      priorityMode === 'unchanged'
        ? undefined
        : priorityMode === 'pin'
          ? pinTarget
          : (priorityNumber ?? null),
  });

  const canApply =
    !busy &&
    selectedNames.length > 0 &&
    !proxyInvalid &&
    !priorityInvalid &&
    !isBatchFieldPlanEmpty(plan);

  const reset = () => {
    setProxyMode('unchanged');
    setProxyInput('');
    setPriorityMode('unchanged');
    setPriorityInput('');
  };

  const close = () => {
    reset();
    onClose();
  };

  const apply = () => {
    if (!canApply) return;
    onApply(plan.fields, plan.optimistic);
    reset();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      closeDisabled={busy}
      width={560}
      title={t('auth_files.batch_fields_title')}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button onClick={apply} disabled={!canApply} loading={busy}>
            {t('auth_files.batch_fields_apply')}
          </Button>
        </>
      }
    >
      <p className={styles.subtitle}>
        {t('auth_files.batch_fields_subtitle', { count: selectedNames.length })}
      </p>

      <section className={styles.section}>
        <span className={styles.sectionLabel}>{t('auth_files.batch_fields_proxy_mode')}</span>
        <Select
          value={proxyMode}
          onChange={(value) => setProxyMode(value as ProxyMode)}
          disabled={busy}
          ariaLabel={t('auth_files.batch_fields_proxy_mode')}
          options={[
            { value: 'unchanged', label: t('auth_files.batch_fields_mode_unchanged') },
            { value: 'set', label: t('auth_files.batch_fields_mode_set') },
            { value: 'clear', label: t('auth_files.batch_fields_mode_clear') },
          ]}
        />
        {proxyMode === 'set' && (
          <>
            <Input
              value={proxyInput}
              onChange={(event) => setProxyInput(event.target.value)}
              placeholder={t('auth_files.batch_fields_proxy_placeholder')}
              label={t('auth_files.batch_fields_proxy_label')}
              hint={t('auth_files.batch_fields_proxy_hint')}
              error={proxyInvalid ? t('auth_files.batch_fields_proxy_invalid') : undefined}
              disabled={busy}
              spellCheck={false}
              autoComplete="off"
            />
            {pool.length > 0 && (
              <div className={styles.pool}>
                <div className={styles.poolTitle}>{t('auth_files.batch_fields_proxy_pool')}</div>
                <div className={styles.poolList}>
                  {pool.map((entry) => (
                    <button
                      key={entry.url}
                      type="button"
                      className={styles.poolChip}
                      onClick={() => setProxyInput(entry.url)}
                      disabled={busy}
                      title={t('auth_files.batch_fields_proxy_pool_used_by', {
                        count: entry.members.length,
                      })}
                    >
                      <span className={styles.poolChipLabel}>{entry.label}</span>
                      <span className={styles.poolChipCount}>{entry.members.length}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </section>

      <section className={styles.section}>
        <span className={styles.sectionLabel}>{t('auth_files.batch_fields_priority_mode')}</span>
        <Select
          value={priorityMode}
          onChange={(value) => setPriorityMode(value as PriorityMode)}
          disabled={busy}
          ariaLabel={t('auth_files.batch_fields_priority_mode')}
          options={[
            { value: 'unchanged', label: t('auth_files.batch_fields_mode_unchanged') },
            { value: 'set', label: t('auth_files.batch_fields_mode_set') },
            { value: 'pin', label: t('auth_files.batch_fields_mode_pin') },
          ]}
        />
        {priorityMode === 'set' && (
          <Input
            value={priorityInput}
            onChange={(event) => setPriorityInput(event.target.value)}
            placeholder={t('auth_files.batch_fields_priority_placeholder')}
            label={t('auth_files.batch_fields_priority_label')}
            hint={t('auth_files.batch_fields_priority_hint')}
            error={priorityInvalid ? t('auth_files.batch_fields_priority_invalid') : undefined}
            disabled={busy}
            type="number"
            step={1}
          />
        )}
        {priorityMode === 'pin' && (
          <p className={styles.pinHint}>
            {t('auth_files.batch_fields_pin_hint', { priority: pinTarget })}
          </p>
        )}
      </section>
    </Modal>
  );
}

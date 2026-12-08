import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import type { AuthFileFieldFailure } from '@/features/authFiles/fieldActions';
import styles from './AuthFileRefreshResults.module.scss';

/**
 * Per-credential failures from a batch proxy/priority write. The toast only
 * carries counts, so without this the operator cannot tell which credential
 * refused the value (usually `invalid proxy_url` or a locked file).
 *
 * The list is transient: it is cleared on close and replaced by the next batch,
 * because the credentials keep their previous values and there is nothing to
 * re-run later.
 */
export function BatchFieldFailuresDialog({
  failures,
  onClose,
}: {
  failures: AuthFileFieldFailure[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Modal
      open={failures.length > 0}
      title={t('auth_files.batch_fields_failures_title')}
      onClose={onClose}
      footer={<Button onClick={onClose}>{t('common.close')}</Button>}
    >
      <div>
        <p role="status">
          {t('auth_files.batch_fields_failures_intro', { count: failures.length })}
        </p>
        <ul className={styles.results}>
          {failures.map((failure) => (
            <li key={failure.name} className={styles.result}>
              <strong className={styles.identity}>{failure.name}</strong>
              <span className={styles.failure}>{t('auth_files.batch_fields_failures_item')}</span>
              {failure.message && <p className={styles.error}>{failure.message}</p>}
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

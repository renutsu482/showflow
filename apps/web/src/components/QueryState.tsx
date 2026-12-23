import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Spinner } from '@showflow/ui';

import styles from './QueryState.module.css';

interface QueryLike {
  isPending: boolean;
  isError: boolean;
  /** With data on screen a failed refresh does not replace it; the page may show its own notice. */
  data?: unknown;
  refetch: () => unknown;
}

/** Loading and error states shared by every list page. */
export function QueryState({ query, children }: { query: QueryLike; children: () => ReactNode }) {
  const { t } = useTranslation();
  if (query.isPending) {
    return (
      <div className={styles.center}>
        <Spinner size={18} label={t('common.loading')} />
      </div>
    );
  }
  if (query.isError && query.data === undefined) {
    return (
      <div className={styles.padded}>
        <Alert tone="error" title={t('errors.loadFailed')}>
          <Button size="sm" onClick={() => void query.refetch()} className={styles.retry}>
            {t('common.retry')}
          </Button>
        </Alert>
      </div>
    );
  }
  return <>{children()}</>;
}

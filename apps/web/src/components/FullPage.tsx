import { Alert, Button, Spinner } from '@showflow/ui';
import { useTranslation } from 'react-i18next';

import styles from './FullPage.module.css';

export function FullPageLoader() {
  const { t } = useTranslation();
  return (
    <div className={styles.center}>
      <Spinner size={20} label={t('app.loadingSession')} />
    </div>
  );
}

export function FullPageError({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <div className={styles.center}>
      <div className={styles.box}>
        <Alert tone="error">{t('errors.network')}</Alert>
        <Button onClick={onRetry}>{t('common.retry')}</Button>
      </div>
    </div>
  );
}

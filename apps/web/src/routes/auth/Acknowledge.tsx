import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Alert, Button, FormStack } from '@showflow/ui';

import { isApiError } from '../../api/client';
import { useAckSummary, useAcknowledge } from '../../api/hooks';
import { errorMessage } from '../../components/errors';
import { FullPageLoader } from '../../components/FullPage';
import { formatDateTime } from '../../i18n/format';
import { AuthLayout } from './AuthLayout';
import styles from './AuthLayout.module.css';

/**
 * Opened from the link in a lead notification, without signing in. Acknowledging needs a
 * click, so mail scanners that open links do not acknowledge anything.
 */
export function Acknowledge() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const summary = useAckSummary(token);
  const acknowledge = useAcknowledge(token);

  if (token && summary.isPending) return <FullPageLoader />;

  const error = summary.error ?? acknowledge.error;
  const expired = isApiError(error, 410, 'expired');
  const invalid = !token || isApiError(error, 404, 'invalid_token') || isApiError(error, 400);
  const data = summary.data;

  return (
    <AuthLayout title={t('ack.title')}>
      {expired ? (
        <Alert tone="error">{t('ack.expired')}</Alert>
      ) : invalid ? (
        <Alert tone="error">{t('ack.invalid')}</Alert>
      ) : !data ? (
        <Alert tone="error">{errorMessage(t, error)}</Alert>
      ) : (
        <FormStack>
          <dl className={styles.facts}>
            <dt>{t('ack.company')}</dt>
            <dd>{data.tenantName}</dd>
            <dt>{t('ack.branch')}</dt>
            <dd>{data.locationName ?? t('common.notSet')}</dd>
            <dt>{t('ack.received')}</dt>
            <dd>{formatDateTime(data.receivedAt)}</dd>
          </dl>
          {data.acknowledged ? (
            <Alert tone="success">
              {data.acknowledged.by
                ? t('ack.doneBy', {
                    name: data.acknowledged.by,
                    time: formatDateTime(data.acknowledged.at),
                  })
                : t('ack.done', { time: formatDateTime(data.acknowledged.at) })}
            </Alert>
          ) : (
            <>
              <p className={styles.text}>{t('ack.explain')}</p>
              {acknowledge.isError && (
                <Alert tone="error">{errorMessage(t, acknowledge.error)}</Alert>
              )}
              <Button
                variant="primary"
                fullWidth
                loading={acknowledge.isPending}
                onClick={() => acknowledge.mutate()}
              >
                {t('ack.submit')}
              </Button>
            </>
          )}
          <p className={styles.text}>{t('ack.details')}</p>
        </FormStack>
      )}
    </AuthLayout>
  );
}

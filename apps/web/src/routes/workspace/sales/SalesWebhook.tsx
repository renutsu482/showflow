import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconCopy } from '@tabler/icons-react';
import { Alert, Button } from '@showflow/ui';

import { useCreateSalesKey, useSalesWebhook } from '../../../api/hooks';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { errorMessage } from '../../../components/errors';
import { QueryState } from '../../../components/QueryState';
import { formatDateTime } from '../../../i18n/format';
import styles from './sales.module.css';

/** Address and key of the incoming webhook, for an ERP system or an automation. */
export function SalesWebhook() {
  const { t } = useTranslation();
  const webhook = useSalesWebhook();
  const create = useCreateSalesKey();
  const [confirm, setConfirm] = useState(false);
  const [copied, setCopied] = useState<'done' | 'failed' | null>(null);
  const key = create.data?.key;

  const run = () => {
    setCopied(null);
    create.mutate(undefined, { onSettled: () => setConfirm(false) });
  };

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied('done');
    } catch {
      setCopied('failed');
    }
  };

  return (
    <QueryState query={webhook}>
      {() => (
        <>
          <p className={styles.muted}>{t('sales.webhook.hint')}</p>
          <code className={styles.code}>POST {webhook.data!.url}</code>
          <p className={styles.muted}>
            {webhook.data!.keyCreatedAt
              ? t('sales.webhook.keyFrom', { date: formatDateTime(webhook.data!.keyCreatedAt) })
              : t('sales.webhook.noKey')}
          </p>
          {key && (
            <Alert tone="success" title={t('sales.webhook.once')}>
              <code className={styles.code}>{key}</code>
              <Button size="sm" onClick={() => void copy(key)}>
                <IconCopy size={14} stroke={1.75} />
                {t('sales.webhook.copy')}
              </Button>{' '}
              <span role="status">
                {copied && t(copied === 'done' ? 'forms.copied' : 'sales.webhook.copyFailed')}
              </span>
            </Alert>
          )}
          {create.isError && <Alert tone="error">{errorMessage(t, create.error)}</Alert>}
          <div>
            <Button
              size="sm"
              disabled={create.isPending}
              onClick={() => (webhook.data!.keyCreatedAt ? setConfirm(true) : run())}
            >
              {t(webhook.data!.keyCreatedAt ? 'sales.webhook.replace' : 'sales.webhook.create')}
            </Button>
          </div>
          <ConfirmDialog
            open={confirm}
            title={t('sales.webhook.replaceTitle')}
            description={t('sales.webhook.replaceDescription')}
            confirmLabel={t('sales.webhook.replace')}
            pending={create.isPending}
            error={null}
            onCancel={() => setConfirm(false)}
            onConfirm={run}
          />
        </>
      )}
    </QueryState>
  );
}

import { canManageWebhooks, MAX_WEBHOOKS_PER_FORM, webhookBodySchema } from '@showflow/shared';
import {
  IconAbc,
  IconCircleDot,
  IconPlus,
  IconSend,
  IconWebhook,
  IconWorld,
} from '@tabler/icons-react';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Drawer,
  EmptyState,
  Field,
  FormStack,
  Input,
  Spinner,
  type Tone,
} from '@showflow/ui';
import type { TFunction } from 'i18next';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';

import {
  useDeleteWebhook,
  useRotateWebhookSecret,
  useSaveWebhook,
  useTestWebhook,
  useWebhookDeliveries,
  useWebhooks,
} from '../../../api/hooks';
import type { Webhook, WebhookDelivery } from '../../../api/types';
import { useSession } from '../../../auth/guards';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { DataTable, type Column } from '../../../components/DataTable';
import { errorMessage } from '../../../components/errors';
import { QueryState } from '../../../components/QueryState';
import { formatTimestamp } from '../../../i18n/format';
import settings from '../settings.module.css';
import styles from './editor.module.css';

const TONES: Record<WebhookDelivery['status'], Tone> = {
  queued: 'neutral',
  sent: 'accent',
  failed: 'danger',
  cancelled: 'neutral',
};

function DeliveryBadge({ delivery }: { delivery: Pick<WebhookDelivery, 'status' | 'lastError'> }) {
  const { t } = useTranslation();
  // Failed before and still waiting: something is wrong, but it is not over yet.
  const retrying = delivery.status === 'queued' && delivery.lastError !== null;
  return (
    <Badge tone={retrying ? 'warning' : TONES[delivery.status]}>
      {t(`forms.webhooks.deliveryStatus.${retrying ? 'retrying' : delivery.status}`)}
    </Badge>
  );
}

/** What went wrong, for people who do not read HTTP codes. */
function failureText(t: TFunction, { lastError, responseStatus }: WebhookDelivery) {
  if (!lastError) return null;
  if (responseStatus === null) {
    return t(`forms.webhooks.failures.${lastError}`, {
      defaultValue: t('forms.webhooks.failures.connection_failed'),
    });
  }
  return responseStatus >= 300 && responseStatus < 400
    ? t('forms.webhooks.failures.redirect')
    : t('forms.webhooks.failures.status', { status: responseStatus });
}

/** Receivers of new requests. Saved on their own, not with the form. */
export function WebhooksTab({ formId }: { formId: string }) {
  const { t } = useTranslation();
  const me = useSession();
  return (
    <div className={styles.webhooksTab}>
      {me.role && canManageWebhooks(me.role) ? (
        <WebhookList formId={formId} />
      ) : (
        <Alert tone="info">{t('forms.webhooks.noAccess')}</Alert>
      )}
    </div>
  );
}

function WebhookList({ formId }: { formId: string }) {
  const { t } = useTranslation();
  const query = useWebhooks(formId);
  const [openId, setOpenId] = useState<string | null>(null);
  const hooks = query.data ?? [];
  const full = hooks.length >= MAX_WEBHOOKS_PER_FORM;
  const selected = hooks.find((w) => w.id === openId) ?? null;

  const columns: Column<Webhook>[] = [
    { id: 'name', header: t('forms.name'), icon: <IconAbc size={14} />, cell: (w) => w.name },
    {
      id: 'host',
      header: t('forms.webhooks.receiver'),
      icon: <IconWorld size={14} />,
      muted: true,
      cell: (w) => new URL(w.url).host,
    },
    {
      id: 'status',
      header: t('forms.status'),
      icon: <IconCircleDot size={14} />,
      cell: (w) => (
        <Badge tone={w.active ? 'accent' : 'neutral'}>
          {t(w.active ? 'forms.active' : 'forms.inactive')}
        </Badge>
      ),
    },
    {
      id: 'last',
      header: t('forms.webhooks.lastDelivery'),
      icon: <IconSend size={14} />,
      cell: (w) =>
        w.lastDelivery ? <DeliveryBadge delivery={w.lastDelivery} /> : t('common.notSet'),
    },
  ];

  const create = (
    <Button
      size="sm"
      icon={<IconPlus size={14} />}
      disabled={full}
      onClick={() => setOpenId('new')}
    >
      {t('forms.webhooks.create')}
    </Button>
  );

  return (
    <>
      <p className={settings.muted}>{t('forms.webhooks.intro')}</p>
      <Alert tone="warning">{t('forms.webhooks.privacy')}</Alert>
      <QueryState query={query}>
        {() =>
          hooks.length > 0 ? (
            <>
              <DataTable
                label={t('forms.webhooks.table')}
                data={hooks}
                columns={columns}
                getRowId={(w) => w.id}
                minWidth={560}
                selectedId={openId}
                onRowActivate={(w) => setOpenId(w.id)}
              />
              <div className={styles.webhookActions}>
                {create}
                {full && (
                  <span className={settings.muted}>
                    {t('forms.webhooks.limit', { count: MAX_WEBHOOKS_PER_FORM })}
                  </span>
                )}
              </div>
            </>
          ) : (
            <EmptyState
              icon={<IconWebhook size={18} />}
              title={t('forms.webhooks.emptyTitle')}
              description={t('forms.webhooks.emptyDescription')}
              action={create}
            />
          )
        }
      </QueryState>
      {(selected || openId === 'new') && (
        <WebhookDrawer
          key={selected?.id ?? 'new'}
          formId={formId}
          webhook={selected}
          onSaved={(webhook) => setOpenId(webhook.id)}
          onClose={() => setOpenId(null)}
        />
      )}
    </>
  );
}

const toDraft = (webhook: Webhook | null) => ({
  name: webhook?.name ?? '',
  url: webhook?.url ?? '',
  active: webhook?.active ?? true,
});

function WebhookDrawer({
  formId,
  webhook,
  onSaved,
  onClose,
}: {
  formId: string;
  webhook: Webhook | null;
  onSaved: (webhook: Webhook) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const save = useSaveWebhook(formId);
  const remove = useDeleteWebhook(formId);
  const [draft, setDraft] = useState(() => toDraft(webhook));
  const [submitted, setSubmitted] = useState(false);
  const [confirm, setConfirm] = useState<'delete' | 'discard' | null>(null);

  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(webhook));
  const requestClose = () => (dirty ? setConfirm('discard') : onClose());
  const change = (patch: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...patch }));
  const parsed = webhookBodySchema.safeParse(draft);
  const invalid = (key: string) =>
    submitted && !parsed.success && parsed.error.issues.some((issue) => issue.path[0] === key);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!parsed.success) return;
    const { data } = parsed;
    const body = webhook
      ? {
          ...(data.name !== webhook.name && { name: data.name }),
          ...(data.url !== webhook.url && { url: data.url }),
          ...(data.active !== webhook.active && { active: data.active }),
        }
      : data;
    save.mutate(
      { id: webhook?.id, body },
      {
        onSuccess: (saved) => {
          setDraft(toDraft(saved));
          setSubmitted(false);
          onSaved(saved);
        },
      },
    );
  };

  return (
    <Drawer
      open
      onClose={requestClose}
      title={webhook?.name ?? t('forms.webhooks.createTitle')}
      closeLabel={t('common.close')}
      footer={
        <>
          {webhook && (
            <Button variant="danger" onClick={() => setConfirm('delete')}>
              {t('common.delete')}
            </Button>
          )}
          <Button onClick={requestClose}>{t(dirty ? 'common.cancel' : 'common.close')}</Button>
          <Button type="submit" form="webhook-form" variant="primary" loading={save.isPending}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <FormStack>
        <form id="webhook-form" onSubmit={onSubmit} noValidate>
          <FormStack>
            {save.isError && (
              <Alert tone="error">
                {errorMessage(t, save.error, {
                  webhook_limit: t('forms.webhooks.limit', { count: MAX_WEBHOOKS_PER_FORM }),
                })}
              </Alert>
            )}
            <Field
              label={t('forms.name')}
              required
              error={invalid('name') ? t('validation.required') : undefined}
            >
              <Input
                placeholder={t('forms.webhooks.namePlaceholder')}
                maxLength={100}
                value={draft.name}
                onChange={(e) => change({ name: e.target.value })}
              />
            </Field>
            <Field
              label={t('forms.webhooks.url')}
              required
              hint={t('forms.webhooks.urlHint')}
              error={invalid('url') ? t('forms.webhooks.invalidUrl') : undefined}
            >
              <Input
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://"
                value={draft.url}
                onChange={(e) => change({ url: e.target.value })}
              />
            </Field>
            <Checkbox
              label={t('forms.webhooks.activeLabel')}
              description={t('forms.webhooks.activeHint')}
              checked={draft.active}
              onChange={(e) => change({ active: e.target.checked })}
            />
          </FormStack>
        </form>
        {webhook && (
          <>
            <SecretSection formId={formId} webhook={webhook} />
            <DeliverySection webhook={webhook} canTest={!dirty} />
          </>
        )}
      </FormStack>

      <ConfirmDialog
        open={confirm === 'discard'}
        title={t('common.discardTitle')}
        description={t('common.discardDescription')}
        confirmLabel={t('common.discard')}
        onCancel={() => setConfirm(null)}
        onConfirm={onClose}
      />
      {webhook && (
        <ConfirmDialog
          open={confirm === 'delete'}
          title={t('forms.deleteTitle', { name: webhook.name })}
          description={t('forms.webhooks.deleteDescription')}
          confirmLabel={t('common.delete')}
          pending={remove.isPending}
          error={remove.isError ? errorMessage(t, remove.error) : null}
          onCancel={() => {
            remove.reset();
            setConfirm(null);
          }}
          onConfirm={() => remove.mutate(webhook.id, { onSuccess: onClose })}
        />
      )}
    </Drawer>
  );
}

function SecretSection({ formId, webhook }: { formId: string; webhook: Webhook }) {
  const { t } = useTranslation();
  const rotate = useRotateWebhookSecret(formId);
  const [shown, setShown] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [copied, setCopied] = useState<'done' | 'failed' | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(webhook.secret);
      setCopied('done');
    } catch {
      // Shown, so that it can be copied by hand.
      setShown(true);
      setCopied('failed');
    }
  };

  return (
    <section className={styles.webhookSection} aria-labelledby="webhook-secret">
      <h3 id="webhook-secret" className={settings.sectionTitle}>
        {t('forms.webhooks.secret')}
      </h3>
      <p className={settings.muted}>{t('forms.webhooks.secretHint')}</p>
      <code className={settings.code}>{shown ? webhook.secret : '•'.repeat(24)}</code>
      <div className={styles.webhookActions}>
        <Button size="sm" onClick={() => setShown(!shown)}>
          {t(shown ? 'forms.webhooks.hide' : 'forms.webhooks.show')}
        </Button>
        <Button size="sm" onClick={() => void copy()}>
          {t('forms.webhooks.copy')}
        </Button>
        <Button size="sm" onClick={() => setConfirm(true)}>
          {t('forms.webhooks.rotate')}
        </Button>
        <span role="status" className={settings.muted}>
          {copied && t(copied === 'done' ? 'forms.copied' : 'forms.webhooks.copyFailed')}
        </span>
      </div>
      <ConfirmDialog
        open={confirm}
        title={t('forms.webhooks.rotateTitle')}
        description={t('forms.webhooks.rotateDescription')}
        confirmLabel={t('forms.webhooks.rotateConfirm')}
        pending={rotate.isPending}
        error={rotate.isError ? errorMessage(t, rotate.error) : null}
        onCancel={() => {
          rotate.reset();
          setConfirm(false);
        }}
        onConfirm={() =>
          rotate.mutate(webhook.id, {
            onSuccess: () => {
              setConfirm(false);
              setCopied(null);
            },
          })
        }
      />
    </section>
  );
}

function DeliverySection({ webhook, canTest }: { webhook: Webhook; canTest: boolean }) {
  const { t } = useTranslation();
  const test = useTestWebhook(webhook);
  const query = useWebhookDeliveries(webhook.id);

  return (
    <section className={styles.webhookSection} aria-labelledby="webhook-deliveries">
      <h3 id="webhook-deliveries" className={settings.sectionTitle}>
        {t('forms.webhooks.deliveries')}
      </h3>
      <p className={settings.muted}>
        {t(canTest ? 'forms.webhooks.testHint' : 'forms.webhooks.saveFirst')}
      </p>
      <div>
        <Button
          size="sm"
          icon={<IconSend size={14} />}
          disabled={!canTest}
          loading={test.isPending}
          onClick={() => test.mutate()}
        >
          {t('forms.webhooks.test')}
        </Button>
      </div>
      {test.isError && <Alert tone="error">{errorMessage(t, test.error)}</Alert>}
      {query.isError && !query.data ? (
        <Alert tone="error">{t('errors.loadFailed')}</Alert>
      ) : !query.data ? (
        <Spinner size={18} label={t('common.loading')} />
      ) : query.data.length === 0 ? (
        <p className={settings.muted}>{t('forms.webhooks.noDeliveries')}</p>
      ) : (
        <ul className={styles.deliveries} aria-live="polite">
          {query.data.map((d) => (
            <li key={d.id}>
              <div className={styles.delivery}>
                <span>{formatTimestamp(d.createdAt)}</span>
                <span className={settings.muted}>
                  {t(d.leadId ? 'forms.webhooks.kindLead' : 'forms.webhooks.kindTest')}
                </span>
                <DeliveryBadge delivery={d} />
              </div>
              {d.status !== 'sent' && d.lastError && (
                <p className={settings.muted}>
                  {failureText(t, d)} {t('forms.webhooks.attempts', { count: d.attempts })}
                  {d.status === 'queued' &&
                    ` ${t('forms.webhooks.nextAttempt', { time: formatTimestamp(d.nextAttemptAt) })}`}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

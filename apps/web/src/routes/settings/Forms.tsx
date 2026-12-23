import { useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  IconAbc,
  IconCalendar,
  IconCopy,
  IconForms,
  IconPlus,
  IconToggleRight,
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
  Fieldset,
  FormStack,
  Input,
  Textarea,
} from '@showflow/ui';
import {
  DEFAULT_FORM_FIELDS,
  DEFAULT_INTEREST_OPTIONS,
  normalizeOrigin,
  type FormBody,
  type FormFields,
} from '@showflow/shared';

import { isApiError } from '../../api/client';
import { useDeleteForm, useForms, useSaveForm } from '../../api/hooks';
import type { WidgetForm } from '../../api/types';
import { can } from '../../auth/access';
import { useSession } from '../../auth/guards';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { DataTable, type Column } from '../../components/DataTable';
import { errorMessage } from '../../components/errors';
import { Page } from '../../components/Page';
import { QueryState } from '../../components/QueryState';
import { formatDate } from '../../i18n/format';
import styles from './settings.module.css';

type Editing = { mode: 'create' } | { mode: 'edit'; form: WidgetForm } | null;

export function embedCode(scriptUrl: string, publicKey: string): string {
  return `<script src="${scriptUrl}" data-form="${publicKey}" async></script>`;
}

export function Forms() {
  const { t } = useTranslation();
  const me = useSession();
  const canEdit = can(me, ['forms', 'edit']);
  const query = useForms();
  const [editing, setEditing] = useState<Editing>(null);

  const columns = useMemo<Column<WidgetForm>[]>(
    () => [
      { id: 'name', header: t('forms.name'), icon: <IconAbc size={14} />, cell: (f) => f.name },
      {
        id: 'domains',
        header: t('forms.domains'),
        icon: <IconWorld size={14} />,
        muted: true,
        cell: (f) =>
          f.allowedOrigins.length > 0 ? (
            f.allowedOrigins.map((o) => o.replace(/^https?:\/\//, '')).join(', ')
          ) : (
            // "Active" next to this would read as working; it is shown nowhere.
            <Badge tone="warning">{t('forms.noDomains')}</Badge>
          ),
      },
      {
        id: 'status',
        header: t('forms.status'),
        icon: <IconToggleRight size={14} />,
        cell: (f) =>
          f.active ? (
            <Badge tone="accent">{t('forms.active')}</Badge>
          ) : (
            <Badge>{t('forms.inactive')}</Badge>
          ),
      },
      {
        id: 'created',
        header: t('forms.createdAt'),
        icon: <IconCalendar size={14} />,
        cell: (f) => formatDate(f.createdAt),
      },
    ],
    [t],
  );

  const forms = query.data?.forms ?? [];
  const scriptUrl = query.data?.embed.scriptUrl ?? '';
  const createButton = canEdit && (
    <Button
      variant="primary"
      size="sm"
      icon={<IconPlus size={14} />}
      onClick={() => setEditing({ mode: 'create' })}
    >
      {t('forms.create')}
    </Button>
  );

  return (
    <Page
      title={t('forms.title')}
      icon={<IconForms size={16} stroke={1.75} />}
      actions={createButton}
    >
      <QueryState query={query}>
        {() =>
          forms.length > 0 ? (
            <DataTable
              label={t('forms.table')}
              data={forms}
              columns={columns}
              getRowId={(f) => f.id}
              minWidth={640}
              selectedId={editing?.mode === 'edit' ? editing.form.id : null}
              onRowActivate={(form) => setEditing({ mode: 'edit', form })}
            />
          ) : (
            <EmptyState
              icon={<IconForms size={18} />}
              title={t('forms.emptyTitle')}
              description={t('forms.emptyDescription')}
              action={createButton || undefined}
            />
          )
        }
      </QueryState>

      {editing && (
        <FormDrawer
          key={editing.mode === 'edit' ? editing.form.id : 'new'}
          form={editing.mode === 'edit' ? editing.form : null}
          scriptUrl={scriptUrl}
          canEdit={canEdit}
          onClose={() => setEditing(null)}
          onCreated={(form) => setEditing({ mode: 'edit', form })}
        />
      )}
    </Page>
  );
}

interface Draft {
  name: string;
  active: boolean;
  origins: string;
  privacyPolicyUrl: string;
  fields: FormFields;
  interestOptions: string;
}

const lines = (value: string) =>
  value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

function toDraft(form: WidgetForm | null): Draft {
  return {
    name: form?.name ?? '',
    active: form?.active ?? true,
    origins: (form?.allowedOrigins ?? []).join('\n'),
    privacyPolicyUrl: form?.privacyPolicyUrl ?? '',
    fields: form?.fields ?? DEFAULT_FORM_FIELDS,
    interestOptions: (form?.interestOptions ?? DEFAULT_INTEREST_OPTIONS).join('\n'),
  };
}

const isHttpUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
};

function FormDrawer({
  form,
  scriptUrl,
  canEdit,
  onClose,
  onCreated,
}: {
  form: WidgetForm | null;
  scriptUrl: string;
  canEdit: boolean;
  onClose: () => void;
  onCreated: (form: WidgetForm) => void;
}) {
  const { t } = useTranslation();
  const save = useSaveForm();
  const [draft, setDraft] = useState<Draft>(() => toDraft(form));
  const [submitted, setSubmitted] = useState(false);
  const [copied, setCopied] = useState<'done' | 'failed' | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const remove = useDeleteForm();
  const [confirmDelete, setConfirmDelete] = useState(false);

  const dirty = canEdit && JSON.stringify(draft) !== JSON.stringify(toDraft(form));
  const requestClose = () => (dirty ? setConfirmDiscard(true) : onClose());

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));
  const setField = (field: keyof FormFields, patch: Partial<FormFields[keyof FormFields]>) =>
    setDraft((d) => {
      const next = { ...d.fields[field], ...patch };
      // A hidden field cannot be required.
      if (!next.enabled) next.required = false;
      return { ...d, fields: { ...d.fields, [field]: next } };
    });

  const invalidOrigins = lines(draft.origins).filter((line) => normalizeOrigin(line) === null);
  const errors = {
    name: draft.name.trim() ? undefined : t('validation.required'),
    origins:
      invalidOrigins.length > 0
        ? t('forms.invalidDomain', { value: invalidOrigins[0] })
        : undefined,
    privacyPolicyUrl: !draft.privacyPolicyUrl.trim()
      ? t('validation.required')
      : isHttpUrl(draft.privacyPolicyUrl.trim())
        ? undefined
        : t('forms.invalidUrl'),
    // An enabled "interest" field without options would be an empty select in the widget.
    interestOptions:
      !draft.fields.interest.enabled ||
      (lines(draft.interestOptions).length >= 1 && lines(draft.interestOptions).length <= 20)
        ? undefined
        : t('forms.interestOptionsRange'),
  };
  const nameTaken = isApiError(save.error, 409, 'name_taken');

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean)) return;
    const body: FormBody = {
      name: draft.name.trim(),
      active: draft.active,
      allowedOrigins: lines(draft.origins),
      privacyPolicyUrl: draft.privacyPolicyUrl.trim(),
      fields: draft.fields,
      interestOptions: lines(draft.interestOptions),
    };
    save.mutate(
      { id: form?.id, body },
      {
        onSuccess: (data) => {
          if (!form && data.form) onCreated(data.form);
          else onClose();
        },
      },
    );
  };

  const code = form ? embedCode(scriptUrl, form.publicKey) : '';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied('done');
    } catch {
      // No clipboard access (permission, or a page without https): say so.
      setCopied('failed');
    }
  };
  const formId = 'widget-form';

  return (
    <Drawer
      open
      onClose={requestClose}
      title={form ? form.name : t('forms.createTitle')}
      closeLabel={t('common.close')}
      footer={
        canEdit && (
          <>
            {form && (
              <Button variant="danger" onClick={() => setConfirmDelete(true)}>
                {t('common.delete')}
              </Button>
            )}
            <Button onClick={requestClose}>{t('common.cancel')}</Button>
            <Button type="submit" form={formId} variant="primary" loading={save.isPending}>
              {t('common.save')}
            </Button>
          </>
        )
      }
    >
      <FormStack>
        {form && (
          <section className={styles.embed} aria-labelledby="embed-title">
            <h3 id="embed-title" className={styles.sectionTitle}>
              {t('forms.embedTitle')}
            </h3>
            <p className={styles.muted}>{t('forms.embedHint')}</p>
            <pre className={styles.code}>
              <code>{code}</code>
            </pre>
            <div>
              <Button size="sm" icon={<IconCopy size={14} />} onClick={() => void copy()}>
                {t('forms.copy')}
              </Button>
              <span role="status" className={styles.copied}>
                {copied === 'done'
                  ? t('forms.copied')
                  : copied === 'failed'
                    ? t('forms.copyFailed')
                    : ''}
              </span>
            </div>
            <Alert tone="info" title={t('forms.storageTitle')}>
              {t('forms.storageText')}
              <pre className={styles.code}>
                <code>{'ShowflowWidget.grantConsent();\nShowflowWidget.revokeConsent();'}</code>
              </pre>
            </Alert>
          </section>
        )}

        <form id={formId} onSubmit={onSubmit} noValidate>
          <fieldset disabled={!canEdit} className={styles.fieldset}>
            <FormStack>
              {!canEdit && <Alert tone="info">{t('common.readOnly')}</Alert>}
              {save.isError && !nameTaken && (
                <Alert tone="error">{errorMessage(t, save.error)}</Alert>
              )}
              <Field
                label={t('forms.name')}
                required
                hint={t('forms.nameHint')}
                error={nameTaken ? t('forms.nameTaken') : submitted ? errors.name : undefined}
              >
                <Input value={draft.name} onChange={(e) => set('name', e.target.value)} />
              </Field>
              <Checkbox
                label={t('forms.activeLabel')}
                description={t('forms.activeHint')}
                checked={draft.active}
                onChange={(e) => set('active', e.target.checked)}
              />
              <Field
                label={t('forms.domains')}
                hint={
                  lines(draft.origins).length === 0
                    ? `${t('forms.noDomainsHint')} ${t('forms.domainsHint')}`
                    : t('forms.domainsHint')
                }
                error={submitted ? errors.origins : undefined}
              >
                <Textarea
                  rows={3}
                  spellCheck={false}
                  placeholder="www.kuechenstudio-weber.example"
                  value={draft.origins}
                  onChange={(e) => set('origins', e.target.value)}
                />
              </Field>
              <Field
                label={t('forms.privacyUrl')}
                required
                hint={t('forms.privacyUrlHint')}
                error={submitted ? errors.privacyPolicyUrl : undefined}
              >
                <Input
                  type="url"
                  inputMode="url"
                  placeholder="https://"
                  value={draft.privacyPolicyUrl}
                  onChange={(e) => set('privacyPolicyUrl', e.target.value)}
                />
              </Field>
              <Fieldset legend={t('forms.fieldsTitle')} hint={t('forms.fieldsHint')}>
                {(['preferredDate', 'interest'] as const).map((field) => (
                  <div key={field} className={styles.fieldToggle}>
                    <Checkbox
                      label={t(`forms.fields.${field}`)}
                      checked={draft.fields[field].enabled}
                      onChange={(e) => setField(field, { enabled: e.target.checked })}
                    />
                    <Checkbox
                      label={t('forms.requiredLabel')}
                      checked={draft.fields[field].required}
                      disabled={!draft.fields[field].enabled}
                      onChange={(e) => setField(field, { required: e.target.checked })}
                    />
                  </div>
                ))}
              </Fieldset>
              {draft.fields.interest.enabled && (
                <Field
                  label={t('forms.interestOptions')}
                  hint={t('forms.interestOptionsHint')}
                  error={submitted ? errors.interestOptions : undefined}
                >
                  <Textarea
                    rows={5}
                    value={draft.interestOptions}
                    onChange={(e) => set('interestOptions', e.target.value)}
                  />
                </Field>
              )}
            </FormStack>
          </fieldset>
        </form>
      </FormStack>
      <ConfirmDialog
        open={confirmDiscard}
        title={t('common.discardTitle')}
        description={t('common.discardDescription')}
        confirmLabel={t('common.discard')}
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={onClose}
      />
      {form && (
        <ConfirmDialog
          open={confirmDelete}
          title={t('forms.deleteTitle', { name: form.name })}
          description={t('forms.deleteDescription')}
          confirmLabel={t('common.delete')}
          pending={remove.isPending}
          error={
            remove.isError ? errorMessage(t, remove.error, { form_in_use: t('forms.inUse') }) : null
          }
          onCancel={() => {
            remove.reset();
            setConfirmDelete(false);
          }}
          onConfirm={() => remove.mutate(form.id, { onSuccess: onClose })}
        />
      )}
    </Drawer>
  );
}

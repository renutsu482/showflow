import { Alert, Button, Checkbox, Field, FormStack, Input, Textarea } from '@showflow/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useDeleteForm } from '../../../api/hooks';
import type { WidgetForm } from '../../../api/types';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { errorMessage } from '../../../components/errors';
import { CopyButton } from './CopyButton';
import settings from '../settings.module.css';
import { invalidOrigin, type Draft } from './draft';
import styles from './editor.module.css';

const embedCode = (scriptUrl: string, publicKey: string) =>
  `<script src="${scriptUrl}" data-form="${publicKey}" async></script>`;
const popupCode = (scriptUrl: string, publicKey: string, label: string) =>
  `<script src="${scriptUrl}" async></script>\n<button type="button" data-showflow-open="${publicKey}">${label}</button>`;

/** Where the form runs: name, status, domains, privacy policy and embed code. */
export function EmbedTab({
  form,
  scriptUrl,
  draft,
  errors,
  nameTaken,
  codeIncomplete,
  canEdit,
  onChange,
}: {
  form: WidgetForm;
  scriptUrl: string;
  draft: Draft;
  errors: Map<string, string>;
  nameTaken: boolean;
  /** The form cannot be active yet. */
  codeIncomplete: boolean;
  canEdit: boolean;
  onChange: (patch: Partial<Draft>) => void;
}) {
  const { t } = useTranslation();
  const remove = useDeleteForm();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const code = embedCode(scriptUrl, form.publicKey);
  const popup = popupCode(scriptUrl, form.publicKey, t('forms.popupButton'));
  const error = (key: string) => {
    const message = errors.get(key);
    return message && t(message, { value: invalidOrigin(draft.origins) });
  };

  return (
    <div className={styles.embedTab}>
      <section className={settings.embed} aria-labelledby="embed-title">
        <h2 id="embed-title" className={settings.sectionTitle}>
          {t('forms.embedTitle')}
        </h2>
        <p className={settings.muted}>{t('forms.embedHint')}</p>
        <pre className={settings.code}>
          <code>{code}</code>
        </pre>
        <CopyButton text={code} label={t('forms.copy')} />
        <h3 className={settings.sectionTitle}>{t('forms.popupTitle')}</h3>
        <p className={settings.muted}>{t('forms.popupHint')}</p>
        <pre className={settings.code}>
          <code>{popup}</code>
        </pre>
        <CopyButton text={popup} label={t('forms.copyPopup')} />
        <Alert tone="info" title={t('forms.storageTitle')}>
          {t('forms.storageText')}
          <pre className={settings.code}>
            <code>{'ShowflowWidget.grantConsent();\nShowflowWidget.revokeConsent();'}</code>
          </pre>
        </Alert>
      </section>

      <fieldset disabled={!canEdit} className={settings.fieldset}>
        <FormStack>
          <Field
            label={t('forms.domains')}
            hint={
              draft.origins.trim()
                ? t('forms.domainsHint')
                : `${t('forms.noDomainsHint')} ${t('forms.domainsHint')}`
            }
            error={error('origins')}
          >
            <Textarea
              rows={3}
              spellCheck={false}
              placeholder="www.kuechenstudio-weber.example"
              value={draft.origins}
              onChange={(e) => onChange({ origins: e.target.value })}
            />
          </Field>
          <Field
            label={t('forms.privacyUrl')}
            required
            hint={t('forms.privacyUrlHint')}
            error={error('privacyPolicyUrl')}
          >
            <Input
              type="url"
              inputMode="url"
              placeholder="https://"
              value={draft.privacyPolicyUrl}
              onChange={(e) => onChange({ privacyPolicyUrl: e.target.value })}
            />
          </Field>
          <Field
            label={t('forms.name')}
            required
            hint={t('forms.nameHint')}
            error={nameTaken ? t('forms.nameTaken') : error('name')}
          >
            <Input value={draft.name} onChange={(e) => onChange({ name: e.target.value })} />
          </Field>
          <Checkbox
            label={t('forms.activeLabel')}
            description={t('forms.activeHint')}
            checked={draft.active}
            aria-invalid={codeIncomplete || undefined}
            aria-describedby={codeIncomplete ? 'code-incomplete' : undefined}
            onChange={(e) => onChange({ active: e.target.checked })}
          />
          {codeIncomplete && (
            <Alert tone="error">
              <span id="code-incomplete">{t('forms.code.incomplete')}</span>
            </Alert>
          )}
          {canEdit && (
            <div>
              <Button variant="danger" onClick={() => setConfirmDelete(true)}>
                {t('forms.delete')}
              </Button>
            </div>
          )}
        </FormStack>
      </fieldset>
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
        // The page leaves for the list as soon as the form is gone from it.
        onConfirm={() => remove.mutate(form.id)}
      />
    </div>
  );
}

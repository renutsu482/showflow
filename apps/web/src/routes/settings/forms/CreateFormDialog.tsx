import { DEFAULT_ACCENT, DEFAULT_FORM_FIELDS, EMPTY_FORM_TEXTS } from '@showflow/shared';
import { Alert, Button, Dialog, Field, FormStack, Input } from '@showflow/ui';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';

import { isApiError } from '../../../api/client';
import { useSaveForm } from '../../../api/hooks';
import type { WidgetForm } from '../../../api/types';
import { errorMessage } from '../../../components/errors';
import { urlError } from './draft';

/** Asks for what a form cannot do without; everything else is set in the editor. */
export function CreateFormDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (form: WidgetForm) => void;
}) {
  const { t } = useTranslation();
  const save = useSaveForm();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const nameTaken = isApiError(save.error, 409, 'name_taken');
  const invalidUrl = urlError(url);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!name.trim() || invalidUrl) return;
    save.mutate(
      {
        body: {
          name: name.trim(),
          active: true,
          allowedOrigins: [],
          privacyPolicyUrl: url.trim(),
          fields: DEFAULT_FORM_FIELDS,
          texts: EMPTY_FORM_TEXTS,
          accentColor: DEFAULT_ACCENT,
        },
      },
      { onSuccess: (data) => data.form && onCreated(data.form) },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('forms.createTitle')}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="create-form" variant="primary" loading={save.isPending}>
            {t('forms.create')}
          </Button>
        </>
      }
    >
      <form id="create-form" onSubmit={onSubmit} noValidate>
        <FormStack>
          {save.isError && !nameTaken && <Alert tone="error">{errorMessage(t, save.error)}</Alert>}
          <Field
            label={t('forms.name')}
            required
            hint={t('forms.nameHint')}
            error={
              nameTaken
                ? t('forms.nameTaken')
                : submitted && !name.trim()
                  ? t('validation.required')
                  : undefined
            }
          >
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field
            label={t('forms.privacyUrl')}
            required
            hint={t('forms.privacyUrlHint')}
            error={submitted && invalidUrl ? t(invalidUrl) : undefined}
          >
            <Input
              type="url"
              inputMode="url"
              placeholder="https://"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </Field>
        </FormStack>
      </form>
    </Dialog>
  );
}

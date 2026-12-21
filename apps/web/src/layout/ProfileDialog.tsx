import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Dialog, Field, FormStack, Input } from '@showflow/ui';

import { isApiError } from '../api/client';
import { useUpdateProfile } from '../api/hooks';
import type { Me } from '../api/types';
import { errorMessage } from '../components/errors';

/** Own name and the mobile number for SMS notifications about new requests. */
export function ProfileDialog({ me, onClose }: { me: Me; onClose: () => void }) {
  const { t } = useTranslation();
  const update = useUpdateProfile();
  const [name, setName] = useState(me.user.name);
  const [phone, setPhone] = useState(me.user.phone ?? '');
  const [submitted, setSubmitted] = useState(false);

  const nameError = name.trim() ? undefined : t('validation.required');
  const phoneInvalid = isApiError(update.error, 400, 'validation_error');
  const formId = 'profile-form';

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (nameError) return;
    update.mutate(
      { name: name.trim(), phone: phone.trim() ? phone.trim() : null },
      { onSuccess: onClose },
    );
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('profile.title')}
      footer={
        <>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form={formId} variant="primary" loading={update.isPending}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={onSubmit} noValidate>
        <FormStack>
          {update.isError && !phoneInvalid && (
            <Alert tone="error">{errorMessage(t, update.error)}</Alert>
          )}
          <Field label={t('profile.name')} required error={submitted ? nameError : undefined}>
            <Input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label={t('profile.email')}>
            <Input value={me.user.email} disabled />
          </Field>
          <Field
            label={t('profile.phone')}
            hint={t('profile.phoneHint')}
            error={phoneInvalid ? t('profile.phoneInvalid') : undefined}
          >
            <Input
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              placeholder="+49 170 1234567"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </Field>
        </FormStack>
      </form>
    </Dialog>
  );
}

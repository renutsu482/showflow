import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { emailSchema, LEAD_SOURCES_STAFF, phoneInputSchema } from '@showflow/shared';
import {
  Alert,
  Button,
  Dialog,
  Field,
  FormRow,
  FormStack,
  Input,
  Select,
  Textarea,
} from '@showflow/ui';

import { isApiError } from '../../../api/client';
import { useCreateLead } from '../../../api/hooks';
import type { Location } from '../../../api/types';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { errorMessage } from '../../../components/errors';

interface Props {
  locations: Location[];
  onClose: () => void;
  onCreated: (id: string) => void;
}

const EMPTY = {
  name: '',
  phone: '',
  email: '',
  locationId: '',
  source: LEAD_SOURCES_STAFF[0] as (typeof LEAD_SOURCES_STAFF)[number],
  interest: '',
  note: '',
};

/** Records a customer who phoned or walked in as a request. */
export function NewLeadDialog({ locations, onClose, onCreated }: Props) {
  const { t } = useTranslation();
  const create = useCreateLead();
  const [form, setForm] = useState(EMPTY);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const dirty = (Object.keys(EMPTY) as (keyof typeof EMPTY)[]).some((k) => form[k] !== EMPTY[k]);
  const requestClose = () => (dirty ? setConfirmDiscard(true) : onClose());
  const [submitted, setSubmitted] = useState(false);
  // isPending reaches the screen a tick late, too late for a double submit.
  const sending = useRef(false);
  const formId = 'new-lead-form';

  const body = {
    ...form,
    name: form.name.trim(),
    phone: form.phone.trim(),
    email: form.email.trim(),
    locationId: form.locationId || (locations.length === 1 ? locations[0]!.id : ''),
    interest: form.interest.trim() || null,
    note: form.note.trim() || null,
  };
  const refused =
    isApiError(create.error, 400) &&
    Array.isArray(create.error.details) &&
    create.error.details.some((d: { path?: unknown }) => d.path === 'phone');
  // The field complains only about the number that was sent; no banner while it is corrected.
  const phoneRefused = refused && create.variables?.phone === body.phone;
  const errors = {
    name: body.name ? undefined : t('validation.required'),
    locationId: body.locationId ? undefined : t('validation.required'),
    phone:
      !body.phone && !body.email
        ? t('leads.new.contactRequired')
        : body.phone && !phoneInputSchema.safeParse(body.phone).success
          ? t('validation.phone')
          : undefined,
    email:
      body.email && !emailSchema.safeParse(body.email).success ? t('validation.email') : undefined,
  };
  const shown = (key: keyof typeof errors) => (submitted ? errors[key] : undefined);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (sending.current || Object.values(errors).some(Boolean)) return;
    sending.current = true;
    create.mutate(body, {
      onSuccess: (detail) => onCreated(detail.lead.id),
      onSettled: () => (sending.current = false),
    });
  };

  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });

  return (
    <>
      <Dialog
        open
        onClose={requestClose}
        title={t('leads.new.title')}
        description={t('leads.new.hint')}
        footer={
          <>
            <Button onClick={requestClose}>{t('common.cancel')}</Button>
            <Button type="submit" form={formId} variant="primary" loading={create.isPending}>
              {t('leads.new.submit')}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={onSubmit} noValidate>
          <FormStack>
            {create.isError && !refused && (
              <Alert tone="error">{errorMessage(t, create.error)}</Alert>
            )}
            <Field label={t('leads.columns.name')} required error={shown('name')}>
              <Input
                maxLength={200}
                value={form.name}
                onChange={(e) => set({ name: e.target.value })}
              />
            </Field>
            <FormRow>
              <Field
                label={t('leads.fields.phone')}
                error={phoneRefused ? t('validation.phone') : shown('phone')}
              >
                <Input
                  type="tel"
                  maxLength={30}
                  value={form.phone}
                  onChange={(e) => set({ phone: e.target.value })}
                />
              </Field>
              <Field label={t('leads.fields.email')} error={shown('email')}>
                <Input
                  type="email"
                  maxLength={254}
                  value={form.email}
                  onChange={(e) => set({ email: e.target.value })}
                />
              </Field>
            </FormRow>
            <FormRow>
              <Field label={t('leads.columns.location')} required error={shown('locationId')}>
                <Select
                  value={body.locationId}
                  placeholder={t('appointments.chooseLocation')}
                  options={locations.map((l) => ({ value: l.id, label: l.name }))}
                  onChange={(e) => set({ locationId: e.target.value })}
                />
              </Field>
              <Field label={t('leads.sections.source')}>
                <Select
                  value={form.source}
                  options={LEAD_SOURCES_STAFF.map((s) => ({
                    value: s,
                    label: t(`leadSource.${s}`),
                  }))}
                  onChange={(e) => set({ source: e.target.value as typeof form.source })}
                />
              </Field>
            </FormRow>
            <Field label={t('leads.fields.interest')} hint={t('common.optional')}>
              <Input
                maxLength={100}
                value={form.interest}
                onChange={(e) => set({ interest: e.target.value })}
              />
            </Field>
            <Field label={t('leads.note')} hint={t('common.optional')}>
              <Textarea
                rows={3}
                maxLength={5000}
                value={form.note}
                onChange={(e) => set({ note: e.target.value })}
              />
            </Field>
          </FormStack>
        </form>
      </Dialog>
      <ConfirmDialog
        open={confirmDiscard}
        title={t('common.discardTitle')}
        description={t('common.discardDescription')}
        confirmLabel={t('common.discard')}
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={onClose}
      />
    </>
  );
}

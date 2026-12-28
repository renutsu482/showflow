import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { TIME_WINDOW_HOURS, type TimeWindow } from '@showflow/shared';
import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  Field,
  FormRow,
  FormStack,
  Input,
  Select,
  Textarea,
} from '@showflow/ui';

import { useCreateAppointment, useUpdateAppointment } from '../../../api/hooks';
import type { LeadAppointment, Location } from '../../../api/types';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { errorMessage } from '../../../components/errors';
import { formatDate, TIME_ZONE } from '../../../i18n/format';
import { addDays, fromLocal, isoDay, isoTime } from '../../../lib/zoned';

const DURATIONS = [30, 45, 60, 90, 120, 180];

export interface AppointmentLead {
  id: string;
  name: string;
  email: string;
  locationId: string | null;
  preferredDate: string | null;
  timeWindow: TimeWindow | null;
  preferredTime: string | null;
}

interface Props {
  lead: AppointmentLead;
  /** Edit this appointment instead of booking a new one. */
  appointment?: LeadAppointment;
  locations: Location[];
  onClose: () => void;
  /** From the calendar: a way to the request behind the appointment. */
  onOpenLead?: () => void;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Start values of the form; exported for tests. */
export function initialAppointmentForm(
  lead: Pick<AppointmentLead, 'locationId' | 'preferredDate' | 'timeWindow' | 'preferredTime'>,
  appointment: LeadAppointment | undefined,
  tz: string,
  now = new Date(),
) {
  if (appointment) {
    const start = new Date(appointment.startsAt);
    const end = new Date(appointment.endsAt);
    return {
      locationId: appointment.locationId,
      day: isoDay(start, tz),
      time: isoTime(start, tz),
      duration: Math.round((end.getTime() - start.getTime()) / 60_000),
      note: appointment.note ?? '',
    };
  }
  // The customer's preferred day, and the preferred time or the start of the time window.
  const hour = lead.timeWindow ? TIME_WINDOW_HOURS[lead.timeWindow][0] : 10;
  const time = lead.preferredTime ?? `${pad(hour)}:00`;
  let day = lead.preferredDate ?? isoDay(now, tz);
  // Never suggest a start that has already passed.
  if (fromLocal(day, time, tz) <= now) day = addDays(isoDay(now, tz), 1);
  return {
    locationId: lead.locationId ?? '',
    day,
    time,
    duration: 60,
    note: '',
  };
}

/** The day and time of day the customer would like instead. */
export const wishText = (t: TFunction, a: LeadAppointment): string =>
  [
    a.rescheduleDay && formatDate(a.rescheduleDay),
    a.rescheduleWindow && t(`timeWindow.${a.rescheduleWindow}`),
  ]
    .filter(Boolean)
    .join(', ');

/** Books or moves an appointment, in the branch's time zone. */
export function AppointmentDialog({ lead, appointment, locations, onClose, onOpenLead }: Props) {
  const { t } = useTranslation();
  const create = useCreateAppointment();
  const update = useUpdateAppointment();
  const mutation = appointment ? update : create;
  const zoneOf = (id: string) => locations.find((l) => l.id === id)?.timezone ?? TIME_ZONE;
  const [initial] = useState(() =>
    initialAppointmentForm(
      lead,
      appointment,
      zoneOf(appointment?.locationId ?? lead.locationId ?? ''),
    ),
  );
  const [form, setForm] = useState(initial);
  const [notify, setNotify] = useState(Boolean(lead.email));
  /** What to do once the user agrees to drop the changes. */
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const dirty =
    notify !== Boolean(lead.email) ||
    (Object.keys(initial) as (keyof typeof initial)[]).some((k) => form[k] !== initial[k]);
  const leave = (go: () => void) => (dirty ? setLeaving(() => go) : go());
  const requestClose = () => leave(onClose);
  const [submitted, setSubmitted] = useState(false);
  const formId = 'appointment-form';
  const reminderHours = locations.find((l) => l.id === form.locationId)?.reminderHours ?? [];
  const reminders = reminderHours.map((h) =>
    h % 24 === 0
      ? t('appointments.days', { count: h / 24 })
      : t('appointments.hours', { count: h }),
  );

  const durations = DURATIONS.includes(form.duration)
    ? DURATIONS
    : [...DURATIONS, form.duration].sort((a, b) => a - b);
  const missing = !form.locationId || !form.day || !form.time;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (missing) return;
    const start = fromLocal(form.day, form.time, zoneOf(form.locationId));
    const end = new Date(start.getTime() + form.duration * 60_000);
    const times = { startsAt: start.toISOString(), endsAt: end.toISOString() };
    const done = { onSuccess: onClose };
    if (appointment) {
      update.mutate(
        {
          id: appointment.id,
          locationId: form.locationId,
          ...times,
          note: form.note.trim() || null,
          notifyCustomer: notify,
        },
        done,
      );
    } else {
      create.mutate(
        {
          leadId: lead.id,
          locationId: form.locationId,
          ...times,
          note: form.note.trim() || null,
          notifyCustomer: notify,
        },
        done,
      );
    }
  };

  return (
    <>
      <Dialog
        open
        onClose={requestClose}
        title={appointment ? t('appointments.editTitle') : t('appointments.newTitle')}
        description={lead.name || undefined}
        footer={
          <>
            {onOpenLead && (
              <Button onClick={() => leave(onOpenLead)}>{t('appointments.openLead')}</Button>
            )}
            <Button onClick={requestClose}>{t('common.cancel')}</Button>
            <Button type="submit" form={formId} variant="primary" loading={mutation.isPending}>
              {appointment ? t('common.save') : t('appointments.book')}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={onSubmit} noValidate>
          <FormStack>
            {mutation.isError && (
              <Alert tone="error">
                {errorMessage(t, mutation.error, {
                  validation_error: t('appointments.invalid'),
                })}
              </Alert>
            )}
            {appointment?.rescheduleRequestedAt && (
              <Alert tone="warning">
                {t('appointments.wish', { time: wishText(t, appointment) })}
                {appointment.rescheduleMessage && (
                  <>
                    <br />„{appointment.rescheduleMessage}“
                  </>
                )}
              </Alert>
            )}
            <Field
              label={t('appointments.location')}
              required
              error={submitted && !form.locationId ? t('validation.required') : undefined}
            >
              <Select
                value={form.locationId}
                placeholder={t('appointments.chooseLocation')}
                options={locations.map((l) => ({ value: l.id, label: l.name }))}
                onChange={(e) => setForm({ ...form, locationId: e.target.value })}
              />
            </Field>
            <FormRow>
              <Field
                label={t('appointments.date')}
                required
                error={submitted && !form.day ? t('validation.required') : undefined}
              >
                <Input
                  type="date"
                  value={form.day}
                  onChange={(e) => setForm({ ...form, day: e.target.value })}
                />
              </Field>
              <Field
                label={t('appointments.start')}
                required
                error={submitted && !form.time ? t('validation.required') : undefined}
              >
                <Input
                  type="time"
                  step={300}
                  value={form.time}
                  onChange={(e) => setForm({ ...form, time: e.target.value })}
                />
              </Field>
              <Field label={t('appointments.duration')}>
                <Select
                  value={String(form.duration)}
                  options={durations.map((d) => ({
                    value: String(d),
                    label: t('appointments.minutes', { count: d }),
                  }))}
                  onChange={(e) => setForm({ ...form, duration: Number(e.target.value) })}
                />
              </Field>
            </FormRow>
            <Field label={t('appointments.note')} hint={t('appointments.noteHint')}>
              <Textarea
                rows={3}
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
              />
            </Field>
            <Checkbox
              label={t('appointments.notify')}
              checked={notify}
              disabled={!lead.email}
              description={
                !lead.email
                  ? t('appointments.noEmail')
                  : reminders.length > 0
                    ? t('appointments.reminders', { times: reminders.join(', ') })
                    : t('appointments.remindersOff')
              }
              onChange={(e) => setNotify(e.target.checked)}
            />
          </FormStack>
        </form>
      </Dialog>
      <ConfirmDialog
        open={leaving !== null}
        title={t('common.discardTitle')}
        description={t('common.discardDescription')}
        confirmLabel={t('common.discard')}
        onCancel={() => setLeaving(null)}
        onConfirm={() => leaving?.()}
      />
    </>
  );
}

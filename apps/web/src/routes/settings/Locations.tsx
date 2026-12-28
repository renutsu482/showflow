import { useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import {
  IconAbc,
  IconBuildingStore,
  IconClock,
  IconMapPin,
  IconPlus,
  IconTrash,
  IconUser,
  IconUserShield,
  IconX,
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
  FormRow,
  FormStack,
  IconButton,
  Input,
  Select,
} from '@showflow/ui';
import {
  COUNTRY_ZONES,
  DEFAULT_WISH_DAYS,
  DEFAULT_WISH_TIMES,
  isHttpsUrl,
  MAX_REMINDER_HOURS,
  MAX_REMINDERS,
  MAX_WISH_TIMES,
  phoneInputSchema,
  type LocationBody,
} from '@showflow/shared';

import { isApiError } from '../../api/client';
import {
  useDeleteLocation,
  useLocations,
  useMemberOptions,
  useSaveLocation,
} from '../../api/hooks';
import type { Location, MemberOption } from '../../api/types';
import { can } from '../../auth/access';
import { useSession } from '../../auth/guards';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { DataTable, type Column } from '../../components/DataTable';
import { errorMessage } from '../../components/errors';
import { Page } from '../../components/Page';
import { QueryState } from '../../components/QueryState';
import styles from './settings.module.css';

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7];

/** The zones of the country, and the stored one if it is another. */
const zonesOf = (country: string, current: string) => [
  ...new Set([...(COUNTRY_ZONES[country] ?? []), current]),
];

type Editing = { mode: 'create' } | { mode: 'edit'; location: Location } | null;

export function Locations() {
  const { t } = useTranslation();
  const me = useSession();
  const canEdit = can(me, ['settings', 'edit']);
  const locations = useLocations();
  const members = useMemberOptions();
  const [picked, setEditing] = useState<Editing>(null);
  // The form editor links to one branch.
  const [params, setParams] = useSearchParams();
  const linked = locations.data?.find((l) => l.id === params.get('branch'));
  const editing: Editing = picked ?? (linked ? { mode: 'edit', location: linked } : null);
  const close = () => {
    setEditing(null);
    if (params.has('branch')) setParams({}, { replace: true });
  };

  const memberName = useMemo(() => {
    const byId = new Map((members.data ?? []).map((m) => [m.id, m.name]));
    return (id: string | null) =>
      // Until the names are there, a set contact must not read as a missing one.
      !id ? t('common.notSet') : !members.data ? '…' : (byId.get(id) ?? t('common.notSet'));
  }, [members.data, t]);

  const columns = useMemo<Column<Location>[]>(
    () => [
      { id: 'name', header: t('locations.name'), icon: <IconAbc size={14} />, cell: (l) => l.name },
      {
        id: 'address',
        header: t('locations.address'),
        icon: <IconMapPin size={14} />,
        muted: true,
        cell: (l) =>
          [l.street, [l.postalCode, l.city].filter(Boolean).join(' ')].filter(Boolean).join(', ') ||
          t('common.notSet'),
      },
      {
        id: 'lead',
        header: t('locations.leadContact'),
        icon: <IconUser size={14} />,
        // Without a branch lead, backup and owners get every request and nothing escalates.
        cell: (l) =>
          l.leadContactMembershipId ? (
            memberName(l.leadContactMembershipId)
          ) : (
            <Badge tone="warning">{t('locations.noContact')}</Badge>
          ),
      },
      {
        id: 'backup',
        header: t('locations.backupContact'),
        icon: <IconUserShield size={14} />,
        cell: (l) => memberName(l.backupContactMembershipId),
      },
      {
        id: 'escalation',
        header: t('locations.escalation'),
        icon: <IconClock size={14} />,
        align: 'end',
        cell: (l) => t('locations.escalationValue', { count: l.escalationMinutes }),
      },
    ],
    [t, memberName],
  );

  return (
    <Page
      title={t('locations.title')}
      icon={<IconBuildingStore size={16} stroke={1.75} />}
      actions={
        canEdit && (
          <Button
            variant="primary"
            size="sm"
            icon={<IconPlus size={14} />}
            onClick={() => setEditing({ mode: 'create' })}
          >
            {t('locations.create')}
          </Button>
        )
      }
    >
      <QueryState query={locations}>
        {() =>
          locations.data && locations.data.length > 0 ? (
            <DataTable
              label={t('locations.table')}
              data={locations.data}
              columns={columns}
              getRowId={(l) => l.id}
              minWidth={720}
              selectedId={editing?.mode === 'edit' ? editing.location.id : null}
              onRowActivate={(location) => setEditing({ mode: 'edit', location })}
            />
          ) : (
            <EmptyState
              icon={<IconBuildingStore size={18} />}
              title={t('locations.emptyTitle')}
              description={t('locations.emptyDescription')}
              action={
                canEdit && (
                  <Button size="sm" onClick={() => setEditing({ mode: 'create' })}>
                    {t('locations.create')}
                  </Button>
                )
              }
            />
          )
        }
      </QueryState>

      {editing && (
        <LocationDrawer
          key={editing.mode === 'edit' ? editing.location.id : 'new'}
          location={editing.mode === 'edit' ? editing.location : null}
          members={members.data ?? []}
          membersLoading={members.isPending}
          canEdit={canEdit}
          onClose={close}
        />
      )}
    </Page>
  );
}

interface Reminder {
  value: number;
  unit: 'hours' | 'days';
}

type LocationForm = Omit<LocationBody, 'reminderHours'> & {
  reminders: Reminder[];
  /** Typed, but not added to the list yet; saved as well. */
  newTime: string;
};

const hoursOf = (r: Reminder) => (r.unit === 'days' ? r.value * 24 : r.value);

function toForm(location: Location | null): LocationForm {
  return {
    name: location?.name ?? '',
    street: location?.street ?? '',
    postalCode: location?.postalCode ?? '',
    city: location?.city ?? '',
    country: location?.country ?? 'DE',
    timezone: location?.timezone ?? 'Europe/Berlin',
    leadContactMembershipId: location?.leadContactMembershipId ?? null,
    backupContactMembershipId: location?.backupContactMembershipId ?? null,
    escalationMinutes: location?.escalationMinutes ?? 15,
    reminders: (location?.reminderHours ?? [24]).map((h) =>
      h % 24 === 0 ? { value: h / 24, unit: 'days' } : { value: h, unit: 'hours' },
    ),
    phone: location?.phone ?? '',
    photoUrl: location?.photoUrl ?? '',
    wishDays: location?.wishDays ?? DEFAULT_WISH_DAYS,
    wishTimes: location?.wishTimes ?? DEFAULT_WISH_TIMES,
    newTime: '',
  };
}

function LocationDrawer({
  location,
  members,
  membersLoading,
  canEdit,
  onClose,
}: {
  location: Location | null;
  members: MemberOption[];
  membersLoading: boolean;
  canEdit: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const save = useSaveLocation();
  const remove = useDeleteLocation();
  const [form, setForm] = useState<LocationForm>(() => toForm(location));
  const [submitted, setSubmitted] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  // Escape, the overlay and "cancel" must not throw typed changes away unasked.
  const dirty = canEdit && JSON.stringify(form) !== JSON.stringify(toForm(location));
  const requestClose = () => (dirty ? setConfirmDiscard(true) : onClose());

  const set = <K extends keyof LocationForm>(key: K, value: LocationForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const reminderHours = form.reminders.map(hoursOf);
  const setReminder = (index: number, patch: Partial<Reminder>) =>
    set(
      'reminders',
      form.reminders.map((r, i) => (i === index ? { ...r, ...patch } : r)),
    );

  const wishTimes = form.newTime
    ? [...new Set([...form.wishTimes, form.newTime])].sort()
    : form.wishTimes;

  const errors = {
    phone:
      !form.phone.trim() || phoneInputSchema.safeParse(form.phone).success
        ? undefined
        : t('locations.phoneInvalid'),
    photoUrl:
      !form.photoUrl.trim() || isHttpsUrl(form.photoUrl.trim())
        ? undefined
        : t('locations.photoInvalid'),
    reminders: reminderHours.some((h) => !Number.isInteger(h) || h < 1 || h > MAX_REMINDER_HOURS)
      ? t('locations.reminderRange')
      : new Set(reminderHours).size < reminderHours.length
        ? t('locations.reminderTwice')
        : undefined,
    name: form.name.trim() ? undefined : t('validation.required'),
    escalationMinutes:
      Number.isInteger(form.escalationMinutes) &&
      form.escalationMinutes >= 1 &&
      form.escalationMinutes <= 1440
        ? undefined
        : t('validation.range', { min: 1, max: 1440 }),
    // The same person twice would make the escalation step empty.
    backup:
      form.backupContactMembershipId !== null &&
      form.backupContactMembershipId === form.leadContactMembershipId
        ? t('locations.sameContact')
        : undefined,
  };
  const nameTaken = isApiError(save.error, 409, 'name_taken');

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean)) return;
    const { reminders: _, newTime: _time, ...body } = form;
    save.mutate(
      { id: location?.id, body: { ...body, name: form.name.trim(), reminderHours, wishTimes } },
      { onSuccess: onClose },
    );
  };

  const contactOptions = members.map((m) => ({ value: m.id, label: m.name }));
  const withoutPhone = (id: string | null) =>
    id !== null && members.some((m) => m.id === id && !m.hasPhone);
  const formId = 'location-form';

  return (
    <Drawer
      open
      onClose={requestClose}
      title={location ? location.name : t('locations.createTitle')}
      closeLabel={t('common.close')}
      footer={
        canEdit && (
          <>
            {location && (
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
      <form id={formId} onSubmit={onSubmit} noValidate>
        <fieldset disabled={!canEdit} className={styles.fieldset}>
          <FormStack>
            {!canEdit && <Alert tone="info">{t('common.readOnly')}</Alert>}
            {save.isError && !nameTaken && (
              <Alert tone="error">
                {errorMessage(t, save.error, {
                  invalid_contact: t('locations.invalidContact'),
                  same_contact: t('locations.sameContact'),
                })}
              </Alert>
            )}
            <Field
              label={t('locations.name')}
              required
              error={nameTaken ? t('locations.nameTaken') : submitted ? errors.name : undefined}
            >
              <Input value={form.name} onChange={(e) => set('name', e.target.value)} />
            </Field>
            <Field label={t('locations.street')}>
              <Input
                autoComplete="street-address"
                value={form.street}
                onChange={(e) => set('street', e.target.value)}
              />
            </Field>
            <FormRow>
              <Field label={t('locations.postalCode')}>
                <Input
                  autoComplete="postal-code"
                  inputMode="numeric"
                  value={form.postalCode}
                  onChange={(e) => set('postalCode', e.target.value)}
                />
              </Field>
              <Field label={t('locations.city')}>
                <Input
                  autoComplete="address-level2"
                  value={form.city}
                  onChange={(e) => set('city', e.target.value)}
                />
              </Field>
            </FormRow>
            <FormRow>
              <Field label={t('locations.country')}>
                <Select
                  value={form.country}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      country: e.target.value,
                      timezone: COUNTRY_ZONES[e.target.value]?.[0] ?? f.timezone,
                    }))
                  }
                  options={Object.keys(COUNTRY_ZONES).map((c) => ({
                    value: c,
                    label: t(`locations.countries.${c}`),
                  }))}
                />
              </Field>
              <Field label={t('locations.timezone')}>
                <Select
                  value={form.timezone}
                  onChange={(e) => set('timezone', e.target.value)}
                  options={zonesOf(form.country, form.timezone).map((z) => ({
                    value: z,
                    label: z,
                  }))}
                />
              </Field>
            </FormRow>
            <Field
              label={t('locations.leadContact')}
              hint={
                form.leadContactMembershipId === null
                  ? t('locations.noLeadContactHint')
                  : withoutPhone(form.leadContactMembershipId)
                    ? t('locations.noPhone')
                    : t('locations.contactHint')
              }
            >
              <Select
                disabled={membersLoading}
                value={form.leadContactMembershipId ?? ''}
                onChange={(e) => set('leadContactMembershipId', e.target.value || null)}
                placeholder={t('locations.noContact')}
                options={contactOptions}
              />
            </Field>
            <Field
              label={t('locations.backupContact')}
              hint={
                withoutPhone(form.backupContactMembershipId)
                  ? t('locations.noPhone')
                  : t('locations.backupHint')
              }
              error={errors.backup}
            >
              <Select
                disabled={membersLoading}
                value={form.backupContactMembershipId ?? ''}
                onChange={(e) => set('backupContactMembershipId', e.target.value || null)}
                placeholder={t('locations.noContact')}
                options={contactOptions}
              />
            </Field>
            <Field
              label={t('locations.escalationMinutes')}
              required
              hint={t('locations.escalationHint')}
              error={submitted ? errors.escalationMinutes : undefined}
            >
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={1440}
                value={Number.isNaN(form.escalationMinutes) ? '' : form.escalationMinutes}
                onChange={(e) => set('escalationMinutes', e.target.valueAsNumber)}
              />
            </Field>
            <Fieldset
              legend={t('locations.reminders')}
              hint={t(form.reminders.length ? 'locations.reminderHint' : 'locations.reminderOff')}
              error={submitted ? errors.reminders : undefined}
            >
              {form.reminders.map((reminder, index) => (
                // The rows have no identity of their own.
                <div key={index} className={styles.reminder}>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    aria-label={t('locations.reminderValue', { number: index + 1 })}
                    value={Number.isNaN(reminder.value) ? '' : reminder.value}
                    onChange={(e) => setReminder(index, { value: e.target.valueAsNumber })}
                  />
                  <Select
                    aria-label={t('locations.reminderUnit', { number: index + 1 })}
                    value={reminder.unit}
                    onChange={(e) =>
                      setReminder(index, { unit: e.target.value as Reminder['unit'] })
                    }
                    options={(['hours', 'days'] as const).map((unit) => ({
                      value: unit,
                      label: t(`locations.reminderUnits.${unit}`),
                    }))}
                  />
                  <IconButton
                    icon={<IconTrash size={14} />}
                    label={t('locations.reminderRemove', { number: index + 1 })}
                    onClick={() =>
                      set(
                        'reminders',
                        form.reminders.filter((_r, i) => i !== index),
                      )
                    }
                  />
                </div>
              ))}
              {form.reminders.length < MAX_REMINDERS && (
                <div>
                  <Button
                    size="sm"
                    icon={<IconPlus size={14} />}
                    onClick={() =>
                      set('reminders', [...form.reminders, { value: 2, unit: 'hours' }])
                    }
                  >
                    {t('locations.reminderAdd')}
                  </Button>
                </div>
              )}
            </Fieldset>
            <Fieldset legend={t('locations.wishDays')} hint={t('locations.wishDaysHint')}>
              <div className={styles.tags}>
                {WEEKDAYS.map((day) => (
                  <Checkbox
                    key={day}
                    label={t(`locations.weekdays.${day}`)}
                    checked={form.wishDays.includes(day)}
                    onChange={(e) =>
                      set(
                        'wishDays',
                        e.target.checked
                          ? [...form.wishDays, day].sort((a, b) => a - b)
                          : form.wishDays.filter((d) => d !== day),
                      )
                    }
                  />
                ))}
              </div>
            </Fieldset>
            <Fieldset legend={t('locations.wishTimes')} hint={t('locations.wishTimesHint')}>
              <div className={styles.tags}>
                {form.wishTimes.map((time) => (
                  <Button
                    key={time}
                    size="sm"
                    icon={<IconX size={14} />}
                    aria-label={t('locations.wishTimeRemove', { time })}
                    onClick={() =>
                      set(
                        'wishTimes',
                        form.wishTimes.filter((other) => other !== time),
                      )
                    }
                  >
                    {time}
                  </Button>
                ))}
              </div>
              {form.wishTimes.length < MAX_WISH_TIMES && (
                <div className={styles.addTime}>
                  <Input
                    type="time"
                    aria-label={t('locations.wishTimeNew')}
                    value={form.newTime}
                    onChange={(e) => set('newTime', e.target.value)}
                  />
                  <Button
                    icon={<IconPlus size={14} />}
                    disabled={!form.newTime}
                    onClick={() => setForm((f) => ({ ...f, wishTimes, newTime: '' }))}
                  >
                    {t('locations.wishTimeAdd')}
                  </Button>
                </div>
              )}
            </Fieldset>
            <Field
              label={t('locations.phone')}
              hint={t('locations.phoneHint')}
              error={submitted ? errors.phone : undefined}
            >
              <Input type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} />
            </Field>
            <Field
              label={t('locations.photoUrl')}
              hint={t('locations.photoHint')}
              error={submitted ? errors.photoUrl : undefined}
            >
              <Input
                type="url"
                inputMode="url"
                placeholder="https://"
                value={form.photoUrl}
                onChange={(e) => set('photoUrl', e.target.value)}
              />
            </Field>
          </FormStack>
        </fieldset>
      </form>

      <ConfirmDialog
        open={confirmDiscard}
        title={t('common.discardTitle')}
        description={t('common.discardDescription')}
        confirmLabel={t('common.discard')}
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={onClose}
      />

      {location && (
        <ConfirmDialog
          open={confirmDelete}
          title={t('locations.deleteTitle')}
          description={t('locations.deleteDescription', { name: location.name })}
          confirmLabel={t('common.delete')}
          pending={remove.isPending}
          error={
            remove.isError
              ? errorMessage(t, remove.error, { location_in_use: t('locations.inUse') })
              : null
          }
          onCancel={() => setConfirmDelete(false)}
          onConfirm={() => remove.mutate(location.id, { onSuccess: onClose })}
        />
      )}
    </Drawer>
  );
}

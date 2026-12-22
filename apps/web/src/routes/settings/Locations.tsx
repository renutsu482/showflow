import { useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  IconAbc,
  IconBuildingStore,
  IconClock,
  IconMapPin,
  IconPlus,
  IconUser,
  IconUserShield,
} from '@tabler/icons-react';
import {
  Alert,
  Button,
  Drawer,
  EmptyState,
  Field,
  FormRow,
  FormStack,
  Input,
  Select,
} from '@showflow/ui';
import type { LocationBody } from '@showflow/shared';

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

const COUNTRIES = ['DE', 'AT', 'CH'] as const;
const TIME_ZONES = ['Europe/Berlin', 'Europe/Vienna', 'Europe/Zurich'];

type Editing = { mode: 'create' } | { mode: 'edit'; location: Location } | null;

export function Locations() {
  const { t } = useTranslation();
  const me = useSession();
  const canEdit = can(me, ['settings', 'edit']);
  const locations = useLocations();
  const members = useMemberOptions();
  const [editing, setEditing] = useState<Editing>(null);

  const memberName = useMemo(() => {
    const byId = new Map((members.data ?? []).map((m) => [m.id, m.name]));
    return (id: string | null) => (id ? (byId.get(id) ?? t('common.notSet')) : t('common.notSet'));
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
        cell: (l) => memberName(l.leadContactMembershipId),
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
              selectedId={editing?.mode === 'edit' ? editing.location.id : null}
              onRowActivate={(location) => setEditing({ mode: 'edit', location })}
            />
          ) : (
            <EmptyState
              icon={<IconBuildingStore size={18} />}
              title={t('locations.emptyTitle')}
              description={t('locations.emptyDescription')}
            />
          )
        }
      </QueryState>

      {editing && (
        <LocationDrawer
          key={editing.mode === 'edit' ? editing.location.id : 'new'}
          location={editing.mode === 'edit' ? editing.location : null}
          members={members.data ?? []}
          canEdit={canEdit}
          onClose={() => setEditing(null)}
        />
      )}
    </Page>
  );
}

function toForm(location: Location | null): LocationBody {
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
  };
}

function LocationDrawer({
  location,
  members,
  canEdit,
  onClose,
}: {
  location: Location | null;
  members: MemberOption[];
  canEdit: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const save = useSaveLocation();
  const remove = useDeleteLocation();
  const [form, setForm] = useState<LocationBody>(() => toForm(location));
  const [submitted, setSubmitted] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const set = <K extends keyof LocationBody>(key: K, value: LocationBody[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const errors = {
    name: form.name.trim() ? undefined : t('validation.required'),
    escalationMinutes:
      Number.isInteger(form.escalationMinutes) &&
      form.escalationMinutes >= 1 &&
      form.escalationMinutes <= 1440
        ? undefined
        : t('validation.range', { min: 1, max: 1440 }),
  };
  const nameTaken = isApiError(save.error, 409, 'name_taken');

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (errors.name || errors.escalationMinutes) return;
    save.mutate(
      { id: location?.id, body: { ...form, name: form.name.trim() } },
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
      onClose={onClose}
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
            <Button onClick={onClose}>{t('common.cancel')}</Button>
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
                {errorMessage(t, save.error, { invalid_contact: t('locations.invalidContact') })}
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
                  onChange={(e) => set('country', e.target.value)}
                  options={COUNTRIES.map((c) => ({
                    value: c,
                    label: t(`locations.countries.${c}`),
                  }))}
                />
              </Field>
              <Field label={t('locations.timezone')}>
                <Select
                  value={form.timezone}
                  onChange={(e) => set('timezone', e.target.value)}
                  options={TIME_ZONES.map((z) => ({ value: z, label: z }))}
                />
              </Field>
            </FormRow>
            <Field
              label={t('locations.leadContact')}
              hint={
                withoutPhone(form.leadContactMembershipId)
                  ? t('locations.noPhone')
                  : t('locations.contactHint')
              }
            >
              <Select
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
            >
              <Select
                value={form.backupContactMembershipId ?? ''}
                onChange={(e) => set('backupContactMembershipId', e.target.value || null)}
                placeholder={t('locations.noContact')}
                options={contactOptions}
              />
            </Field>
            <Field
              label={t('locations.escalationMinutes')}
              required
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
          </FormStack>
        </fieldset>
      </form>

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

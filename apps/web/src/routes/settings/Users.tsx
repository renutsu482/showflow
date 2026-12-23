import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import {
  IconAbc,
  IconBuildingStore,
  IconCalendar,
  IconMail,
  IconPlus,
  IconSend,
  IconShieldLock,
  IconTrash,
  IconUsers,
} from '@tabler/icons-react';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Checkbox,
  Chip,
  Drawer,
  EmptyState,
  Field,
  Fieldset,
  FormStack,
  IconButton,
  Input,
  Select,
} from '@showflow/ui';

import {
  useCreateInvitation,
  useInvitations,
  useLocations,
  useMembers,
  useRemoveMember,
  useRevokeInvitation,
  useRoles,
  useUpdateMember,
} from '../../api/hooks';
import type { Invitation, Location, Member, Role } from '../../api/types';
import { can } from '../../auth/access';
import { useSession } from '../../auth/guards';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { DataTable, type Column } from '../../components/DataTable';
import { errorMessage } from '../../components/errors';
import { Page } from '../../components/Page';
import { QueryState } from '../../components/QueryState';
import { roleName } from '../../components/roleName';
import { LANGUAGES, type Language } from '../../i18n';
import { formatDate, formatDateTime } from '../../i18n/format';
import styles from './settings.module.css';

type View = 'members' | 'invitations';

function useLocationNames(locations: Location[] | undefined) {
  const { t } = useTranslation();
  return useMemo(() => {
    const byId = new Map((locations ?? []).map((l) => [l.id, l.name]));
    return (role: Role | undefined, ids: string[]): ReactNode => {
      // Until roles and branches are there, nobody may read as "without branches".
      if (!role || !locations) return '…';
      if (!role.locationScoped) return t('users.allLocations');
      const names = ids.map((id) => byId.get(id)).filter(Boolean);
      // A branch-bound role without a branch sees no request at all.
      return names.length > 0 ? (
        names.join(', ')
      ) : (
        <Badge tone="warning">{t('users.noLocations')}</Badge>
      );
    };
  }, [locations, t]);
}

const errorCodes = (t: TFunction) => ({
  already_member: t('users.alreadyMember'),
  locations_required: t('users.locationsRequired'),
  last_owner: t('users.lastOwner'),
});

/** Requests are reported to owners and to the contacts of a branch, to nobody else. */
const isNotified = (member: Member, locations: Location[]) =>
  member.roleKey === 'owner' ||
  locations.some(
    (l) => l.leadContactMembershipId === member.id || l.backupContactMembershipId === member.id,
  );

export function Users() {
  const { t } = useTranslation();
  const me = useSession();
  const canEdit = can(me, ['users', 'edit']);
  const [view, setView] = useState<View>('members');
  const [selected, setSelected] = useState<Member | null>(null);
  const [inviting, setInviting] = useState(false);
  const [revoking, setRevoking] = useState<Invitation | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const members = useMembers();
  const invitations = useInvitations();
  const roles = useRoles();
  const locations = useLocations();
  const revoke = useRevokeInvitation();
  const resend = useCreateInvitation();
  const { mutate: sendAgain, isPending: resending, variables: resent } = resend;
  const locationNames = useLocationNames(locations.data);

  const roleById = useMemo(() => new Map((roles.data ?? []).map((r) => [r.id, r])), [roles.data]);

  const memberColumns = useMemo<Column<Member>[]>(
    () => [
      {
        id: 'name',
        header: t('users.name'),
        icon: <IconAbc size={14} />,
        cell: (m) => (
          <span className={styles.nameCell}>
            <Avatar name={m.name} size="sm" />
            {m.name}
            {m.userId === me.user.id && <Badge>{t('users.you')}</Badge>}
          </span>
        ),
      },
      {
        id: 'email',
        header: t('users.email'),
        icon: <IconMail size={14} />,
        muted: true,
        // The warning is here because the name column is fixed and cuts it off on phones.
        cell: (m) => (
          <span className={styles.nameCell}>
            {m.email}
            {!m.hasPhone && isNotified(m, locations.data ?? []) && (
              <Badge tone="warning">{t('users.noPhoneShort')}</Badge>
            )}
          </span>
        ),
      },
      {
        id: 'role',
        header: t('users.role'),
        icon: <IconShieldLock size={14} />,
        cell: (m) => <Badge>{roleName(t, { key: m.roleKey, name: m.roleName })}</Badge>,
      },
      {
        id: 'locations',
        header: t('users.locations'),
        icon: <IconBuildingStore size={14} />,
        muted: true,
        cell: (m) => locationNames(roleById.get(m.roleId), m.locationIds),
      },
      {
        id: 'since',
        header: t('users.memberSince'),
        icon: <IconCalendar size={14} />,
        align: 'end',
        cell: (m) => formatDate(m.createdAt),
      },
    ],
    [t, me.user.id, locationNames, roleById, locations.data],
  );

  const invitationColumns = useMemo<Column<Invitation>[]>(
    () => [
      { id: 'email', header: t('users.email'), icon: <IconMail size={14} />, cell: (i) => i.email },
      {
        id: 'role',
        header: t('users.role'),
        icon: <IconShieldLock size={14} />,
        cell: (i) => {
          const role = roleById.get(i.roleId);
          return <Badge>{role ? roleName(t, role) : t('common.notSet')}</Badge>;
        },
      },
      {
        id: 'locations',
        header: t('users.locations'),
        icon: <IconBuildingStore size={14} />,
        muted: true,
        cell: (i) => locationNames(roleById.get(i.roleId), i.locationIds),
      },
      {
        id: 'expires',
        header: t('users.expires'),
        icon: <IconCalendar size={14} />,
        cell: (i) => formatDateTime(i.expiresAt),
      },
      ...(canEdit
        ? [
            {
              id: 'actions',
              header: '',
              align: 'end' as const,
              cell: (i: Invitation) => (
                <span className={styles.nameCell}>
                  <IconButton
                    size="sm"
                    icon={<IconSend size={14} />}
                    label={t('users.resendLabel', { email: i.email })}
                    disabled={resending}
                    // Inviting the same address again replaces the open invitation.
                    onClick={() => {
                      setNotice(null);
                      sendAgain(
                        {
                          email: i.email,
                          roleId: i.roleId,
                          locationIds: i.locationIds,
                          locale: i.locale,
                        },
                        { onSuccess: () => setNotice(t('users.resent', { email: i.email })) },
                      );
                    }}
                  />
                  <IconButton
                    size="sm"
                    icon={<IconTrash size={14} />}
                    label={t('users.revokeLabel', { email: i.email })}
                    onClick={() => setRevoking(i)}
                  />
                </span>
              ),
            },
          ]
        : []),
    ],
    [t, roleById, locationNames, canEdit, resending, sendAgain],
  );

  const viewChip = (id: View, label: string, count: number | undefined) => (
    <Chip
      active={view === id}
      aria-pressed={view === id}
      onClick={() => {
        // The "invitation sent" note belongs to the invitations list.
        if (id !== 'invitations') setNotice(null);
        setView(id);
      }}
    >
      {label}
      {count !== undefined && ` · ${count}`}
    </Chip>
  );

  return (
    <Page
      title={t('users.title')}
      icon={<IconUsers size={16} stroke={1.75} />}
      actions={
        canEdit && (
          <Button
            variant="primary"
            size="sm"
            icon={<IconPlus size={14} />}
            // The form needs the roles for its default.
            disabled={!roles.data}
            onClick={() => {
              setNotice(null);
              setInviting(true);
            }}
          >
            {t('users.invite')}
          </Button>
        )
      }
      toolbar={
        <>
          {viewChip('members', t('users.members'), members.data?.length)}
          {viewChip('invitations', t('users.invitations'), invitations.data?.length)}
        </>
      }
    >
      {notice && (
        <div className={styles.notice}>
          <Alert tone="success">{notice}</Alert>
        </div>
      )}
      {resend.isError && view === 'invitations' && (
        <div className={styles.notice}>
          <Alert tone="error" title={t('users.resendFailed', { email: resent?.email })}>
            {errorMessage(t, resend.error, errorCodes(t))}
          </Alert>
        </div>
      )}
      {view === 'members' ? (
        <QueryState query={members}>
          {() => (
            <DataTable
              label={t('users.membersTable')}
              data={members.data ?? []}
              columns={memberColumns}
              getRowId={(m) => m.id}
              minWidth={760}
              selectedId={selected?.id}
              onRowActivate={(m) => setSelected(m)}
            />
          )}
        </QueryState>
      ) : (
        <QueryState query={invitations}>
          {() =>
            invitations.data && invitations.data.length > 0 ? (
              <DataTable
                label={t('users.invitationsTable')}
                data={invitations.data}
                columns={invitationColumns}
                getRowId={(i) => i.id}
                minWidth={640}
              />
            ) : (
              <EmptyState
                icon={<IconMail size={18} />}
                title={t('users.noInvitations')}
                description={t('users.noInvitationsDescription')}
              />
            )
          }
        </QueryState>
      )}

      {selected && (
        <MemberDrawer
          key={selected.id}
          member={selected}
          roles={roles.data ?? []}
          locations={locations.data ?? []}
          canEdit={canEdit}
          onClose={() => setSelected(null)}
        />
      )}
      {inviting && (
        <InviteDrawer
          roles={roles.data ?? []}
          locations={locations.data ?? []}
          onClose={() => setInviting(false)}
          onSent={(email) => {
            setInviting(false);
            setView('invitations');
            setNotice(t('users.sent', { email }));
          }}
        />
      )}
      <ConfirmDialog
        open={revoking !== null}
        title={t('users.revokeTitle')}
        description={t('users.revokeDescription', { email: revoking?.email ?? '' })}
        confirmLabel={t('users.revoke')}
        pending={revoke.isPending}
        error={revoke.isError ? errorMessage(t, revoke.error) : null}
        onCancel={() => {
          revoke.reset();
          setRevoking(null);
        }}
        onConfirm={() =>
          revoking && revoke.mutate(revoking.id, { onSuccess: () => setRevoking(null) })
        }
      />
    </Page>
  );
}

function roleOptions(t: TFunction, roles: Role[], isOwner: boolean) {
  return roles.map((role) => ({
    value: role.id,
    label: roleName(t, role),
    // Only owners may hand out the owner role; the API enforces it as well.
    disabled: role.key === 'owner' && !isOwner,
  }));
}

function LocationChecklist({
  locations,
  value,
  onChange,
  error,
}: {
  locations: Location[];
  value: string[];
  onChange: (ids: string[]) => void;
  error?: string;
}) {
  const { t } = useTranslation();
  return (
    <Fieldset legend={t('users.locations')} hint={t('users.locationsHint')} error={error}>
      <div className={styles.locations}>
        {locations.map((location) => (
          <Checkbox
            key={location.id}
            label={location.name}
            checked={value.includes(location.id)}
            onChange={(e) =>
              onChange(
                e.target.checked
                  ? [...value, location.id]
                  : value.filter((id) => id !== location.id),
              )
            }
          />
        ))}
      </div>
    </Fieldset>
  );
}

function MemberDrawer({
  member,
  roles,
  locations,
  canEdit,
  onClose,
}: {
  member: Member;
  roles: Role[];
  locations: Location[];
  canEdit: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const me = useSession();
  const update = useUpdateMember();
  const remove = useRemoveMember();
  const [roleId, setRoleId] = useState(member.roleId);
  const [locationIds, setLocationIds] = useState(member.locationIds);
  const [submitted, setSubmitted] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const dirty = roleId !== member.roleId || locationIds.join() !== member.locationIds.join();
  const requestClose = () => (dirty ? setConfirmDiscard(true) : onClose());
  // Branches that would lose their contact with this member.
  const contactOf = locations
    .filter(
      (l) => l.leadContactMembershipId === member.id || l.backupContactMembershipId === member.id,
    )
    .map((l) => l.name);

  const isSelf = member.userId === me.user.id;
  const isOwner = me.role?.key === 'owner';
  const touchesOwner = member.roleKey === 'owner' && !isOwner;
  const editable = canEdit && !isSelf && !touchesOwner;
  const role = roles.find((r) => r.id === roleId);
  const needsLocations = Boolean(role?.locationScoped);
  const locationsError =
    submitted && needsLocations && locationIds.length === 0
      ? t('users.locationsRequired')
      : undefined;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (locationsError || (needsLocations && locationIds.length === 0)) return;
    update.mutate(
      { id: member.id, body: { roleId, locationIds: needsLocations ? locationIds : [] } },
      { onSuccess: onClose },
    );
  };

  const formId = 'member-form';
  return (
    <Drawer
      open
      onClose={requestClose}
      title={member.name}
      titleAddon={<Avatar name={member.name} size="sm" />}
      closeLabel={t('common.close')}
      footer={
        editable && (
          <>
            <Button variant="danger" onClick={() => setConfirmRemove(true)}>
              {t('users.remove')}
            </Button>
            <Button onClick={requestClose}>{t('common.cancel')}</Button>
            <Button type="submit" form={formId} variant="primary" loading={update.isPending}>
              {t('common.save')}
            </Button>
          </>
        )
      }
    >
      <form id={formId} onSubmit={onSubmit} noValidate>
        <fieldset disabled={!editable} className={styles.fieldset}>
          <FormStack>
            {isSelf && <Alert tone="info">{t('users.selfHint')}</Alert>}
            {!isSelf && touchesOwner && <Alert tone="info">{t('users.ownerHint')}</Alert>}
            {!isSelf && !touchesOwner && !canEdit && (
              <Alert tone="info">{t('common.readOnly')}</Alert>
            )}
            {update.isError && (
              <Alert tone="error">{errorMessage(t, update.error, errorCodes(t))}</Alert>
            )}
            {!member.hasPhone && isNotified(member, locations) && (
              <Alert tone="warning">{t('users.noPhone')}</Alert>
            )}
            <Field label={t('users.email')}>
              <Input value={member.email} readOnly />
            </Field>
            <Field label={t('users.role')} required>
              <Select
                value={roleId}
                onChange={(e) => setRoleId(e.target.value)}
                options={roleOptions(t, roles, isOwner)}
              />
            </Field>
            {needsLocations && (
              <LocationChecklist
                locations={locations}
                value={locationIds}
                onChange={setLocationIds}
                error={locationsError}
              />
            )}
          </FormStack>
        </fieldset>
      </form>
      <ConfirmDialog
        open={confirmRemove}
        title={t('users.removeTitle', { name: member.name })}
        description={
          t('users.removeDescription', { name: member.name }) +
          (contactOf.length > 0
            ? ` ${t('users.removeContactOf', { locations: contactOf.join(', ') })}`
            : '')
        }
        confirmLabel={t('users.remove')}
        pending={remove.isPending}
        error={remove.isError ? errorMessage(t, remove.error, errorCodes(t)) : null}
        onCancel={() => setConfirmRemove(false)}
        onConfirm={() => remove.mutate(member.id, { onSuccess: onClose })}
      />
      <ConfirmDialog
        open={confirmDiscard}
        title={t('common.discardTitle')}
        description={t('common.discardDescription')}
        confirmLabel={t('common.discard')}
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={onClose}
      />
    </Drawer>
  );
}

function InviteDrawer({
  roles,
  locations,
  onClose,
  onSent,
}: {
  roles: Role[];
  locations: Location[];
  onClose: () => void;
  onSent: (email: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const me = useSession();
  const create = useCreateInvitation();
  const isOwner = me.role?.key === 'owner';
  const defaultRole =
    roles.find((r) => r.key === 'store_lead') ?? roles.find((r) => r.key !== 'owner');
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState(defaultRole?.id ?? '');
  const [locationIds, setLocationIds] = useState<string[]>([]);
  const [locale, setLocale] = useState<Language>(i18n.language === 'en' ? 'en' : 'de');
  const [submitted, setSubmitted] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const requestClose = () => (email.trim() ? setConfirmDiscard(true) : onClose());

  const role = roles.find((r) => r.id === roleId);
  const needsLocations = Boolean(role?.locationScoped);
  const errors = {
    email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ? undefined : t('validation.email'),
    role: roleId ? undefined : t('validation.required'),
    locations:
      needsLocations && locationIds.length === 0 ? t('users.locationsRequired') : undefined,
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean)) return;
    const address = email.trim();
    create.mutate(
      { email: address, roleId, locationIds: needsLocations ? locationIds : [], locale },
      { onSuccess: () => onSent(address) },
    );
  };

  const show = (message: string | undefined) => (submitted ? message : undefined);
  const formId = 'invite-form';
  return (
    <Drawer
      open
      onClose={requestClose}
      title={t('users.inviteTitle')}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button onClick={requestClose}>{t('common.cancel')}</Button>
          <Button type="submit" form={formId} variant="primary" loading={create.isPending}>
            {t('users.send')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={onSubmit} noValidate>
        <FormStack>
          {create.isError && (
            <Alert tone="error">{errorMessage(t, create.error, errorCodes(t))}</Alert>
          )}
          <Field label={t('users.email')} required error={show(errors.email)}>
            <Input
              type="email"
              inputMode="email"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label={t('users.role')} required error={show(errors.role)}>
            <Select
              value={roleId}
              onChange={(e) => setRoleId(e.target.value)}
              options={roleOptions(t, roles, isOwner)}
            />
          </Field>
          {needsLocations && (
            <LocationChecklist
              locations={locations}
              value={locationIds}
              onChange={setLocationIds}
              error={show(errors.locations)}
            />
          )}
          <Field label={t('users.inviteLanguage')}>
            <Select
              value={locale}
              onChange={(e) => setLocale(e.target.value as Language)}
              options={LANGUAGES.map((l) => ({ value: l, label: t(`languages.${l}`) }))}
            />
          </Field>
        </FormStack>
      </form>
      <ConfirmDialog
        open={confirmDiscard}
        title={t('common.discardTitle')}
        description={t('common.discardDescription')}
        confirmLabel={t('common.discard')}
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={onClose}
      />
    </Drawer>
  );
}

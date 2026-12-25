import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { IconBellRinging, IconBuildingStore, IconCheck, IconUser } from '@tabler/icons-react';
import { Alert, Badge, Button, Chip, EmptyState, Menu } from '@showflow/ui';

import { leadsSearch, useFollowUps, useLocations, useUpdateFollowUp } from '../../../api/hooks';
import type { FollowUp } from '../../../api/types';
import { can } from '../../../auth/access';
import { useSession } from '../../../auth/guards';
import { DataTable, type Column } from '../../../components/DataTable';
import { errorMessage } from '../../../components/errors';
import { Page } from '../../../components/Page';
import { QueryState } from '../../../components/QueryState';
import { formatDate } from '../../../i18n/format';
import { LeadStatusChip } from '../leads/LeadBits';
import { FollowUpDialog } from './FollowUpDialog';
import styles from './followups.module.css';

/** Open follow-ups by day: overdue, today, upcoming. */
export function FollowUps() {
  const { t } = useTranslation();
  const me = useSession();
  const editable = can(me, ['followups', 'edit']);
  const [params, setParams] = useSearchParams();
  const assignee = params.get('assignee') ?? undefined;
  const locationId = params.get('location') ?? undefined;
  const locations = useLocations().data ?? [];
  const query = useFollowUps(leadsSearch({ locationId, assignee }));
  const [editing, setEditing] = useState<FollowUp | null>(null);
  const [error, setError] = useState<unknown>(null);

  const set = (key: string, value: string | undefined) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };

  const columns: Column<FollowUp>[] = [
    {
      id: 'name',
      header: t('leads.columns.name'),
      cell: (f) => (
        <Link className={styles.link} to={`/leads?lead=${f.leadId}`}>
          {f.name}
        </Link>
      ),
    },
    {
      id: 'due',
      header: t('followUps.due'),
      cell: (f) => `${formatDate(f.dueOn)}${f.dueTime ? `, ${f.dueTime}` : ''}`,
    },
    { id: 'note', header: t('followUps.note'), cell: (f) => f.note ?? t('common.notSet') },
    {
      id: 'phone',
      header: t('leads.fields.phone'),
      cell: (f) =>
        !f.phone ? (
          t('common.notSet')
        ) : f.phone.includes('•') ? (
          f.phone
        ) : (
          <a href={`tel:${f.phone}`}>{f.phone}</a>
        ),
    },
    {
      id: 'status',
      header: t('leads.columns.status'),
      cell: (f) => <LeadStatusChip status={f.leadStatus} />,
    },
    {
      id: 'location',
      header: t('leads.columns.location'),
      cell: (f) => f.locationName ?? t('common.notSet'),
    },
    {
      id: 'assignee',
      header: t('followUps.assignee'),
      cell: (f) => f.assigneeName ?? <Badge tone="warning">{t('followUps.nobody')}</Badge>,
    },
    ...(editable
      ? [
          {
            id: 'actions',
            header: t('followUps.actions'),
            align: 'end' as const,
            cell: (f: FollowUp) => (
              <Actions followUp={f} onEdit={() => setEditing(f)} onError={setError} />
            ),
          },
        ]
      : []),
  ];

  const location = locations.find((l) => l.id === locationId);
  const people = [
    { id: 'me', name: t('followUps.mine') },
    { id: 'none', name: t('followUps.nobody') },
    ...(query.data?.assignees ?? []).filter((p) => p.id !== me.user.id),
  ];

  return (
    <Page
      title={t('nav.followups')}
      icon={<IconBellRinging size={16} stroke={1.75} />}
      toolbar={
        <>
          <Menu
            label={t('followUps.assignee')}
            trigger={(props) => (
              <Chip {...props} icon={<IconUser size={14} />} active={Boolean(assignee)}>
                {people.find((p) => p.id === assignee)?.name ?? t('followUps.assignee')}
              </Chip>
            )}
            items={[{ id: 'all', name: t('followUps.everyone') }, ...people].map((p) => ({
              id: p.id,
              label: p.name,
              checked: p.id === (assignee ?? 'all'),
              onSelect: () => set('assignee', p.id === 'all' ? undefined : p.id),
            }))}
          />
          {locations.length > 1 && (
            <Menu
              label={t('leads.columns.location')}
              trigger={(props) => (
                <Chip {...props} icon={<IconBuildingStore size={14} />} active={Boolean(location)}>
                  {location?.name ?? t('leads.columns.location')}
                </Chip>
              )}
              items={[
                {
                  id: 'all',
                  label: t('followUps.allLocations'),
                  checked: !location,
                  onSelect: () => set('location', undefined),
                },
                ...locations.map((l) => ({
                  id: l.id,
                  label: l.name,
                  checked: l.id === location?.id,
                  onSelect: () => set('location', l.id),
                })),
              ]}
            />
          )}
        </>
      }
    >
      <QueryState query={query}>
        {() => {
          const { today, followUps, total } = query.data!;
          const groups = [
            ['overdue', followUps.filter((f) => f.dueOn < today)],
            ['today', followUps.filter((f) => f.dueOn === today)],
            ['upcoming', followUps.filter((f) => f.dueOn > today)],
          ] as const;
          return (
            <div className={styles.page}>
              {error !== null && (
                <div className={styles.notice}>
                  <Alert tone="error">
                    {errorMessage(t, error, { follow_up_closed: t('followUps.closed') })}
                  </Alert>
                </div>
              )}
              {total > followUps.length && (
                <div className={styles.notice}>
                  <Alert tone="warning">
                    {t('followUps.truncated', { shown: followUps.length, total })}
                  </Alert>
                </div>
              )}
              {followUps.length === 0 && (
                <EmptyState
                  icon={<IconBellRinging size={18} stroke={1.75} />}
                  title={t('empty.followups.title')}
                  description={t(
                    assignee || location
                      ? 'followUps.emptyFiltered'
                      : 'empty.followups.description',
                  )}
                />
              )}
              {groups
                .filter(([, rows]) => rows.length > 0)
                .map(([key, rows]) => (
                  <section key={key} className={styles.group}>
                    <h2>
                      {t(`followUps.groups.${key}`)}
                      <Badge tone={key === 'overdue' ? 'danger' : 'neutral'}>{rows.length}</Badge>
                    </h2>
                    <DataTable
                      label={t(`followUps.groups.${key}`)}
                      data={rows}
                      columns={columns}
                      getRowId={(f) => f.id}
                      minWidth={980}
                    />
                  </section>
                ))}
            </div>
          );
        }}
      </QueryState>
      {editing && (
        <FollowUpDialog
          lead={{ id: editing.leadId, name: editing.name }}
          followUp={editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Page>
  );
}

function Actions({
  followUp,
  onEdit,
  onError,
}: {
  followUp: FollowUp;
  onEdit: () => void;
  onError: (error: unknown) => void;
}) {
  const { t } = useTranslation();
  const update = useUpdateFollowUp(followUp.leadId);
  const { name } = followUp;
  return (
    <div className={styles.actions}>
      <Button size="sm" onClick={onEdit} aria-label={t('followUps.editFor', { name })}>
        {t('followUps.edit')}
      </Button>
      <Button
        size="sm"
        icon={<IconCheck size={14} />}
        loading={update.isPending}
        aria-label={t('followUps.doneFor', { name })}
        onClick={() =>
          update.mutate(
            { id: followUp.id, status: 'done' },
            { onSuccess: () => onError(null), onError },
          )
        }
      >
        {t('followUps.done')}
      </Button>
    </div>
  );
}

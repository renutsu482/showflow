import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import {
  IconActivity,
  IconBox,
  IconCalendar,
  IconClock,
  IconHistory,
  IconNetwork,
  IconRefresh,
  IconUser,
} from '@tabler/icons-react';
import { AUDIT_ACTIONS } from '@showflow/shared';
import { Alert, Badge, Button, Chip, Drawer, EmptyState, Menu } from '@showflow/ui';

import { leadsSearch, useAuditLog, useLocations, useMembers, useRoles } from '../../api/hooks';
import type { AuditEntry } from '../../api/types';
import { can } from '../../auth/access';
import { useSession } from '../../auth/guards';
import { DataTable, type Column } from '../../components/DataTable';
import { errorMessage } from '../../components/errors';
import { Page } from '../../components/Page';
import { QueryState } from '../../components/QueryState';
import { formatTimestamp } from '../../i18n/format';
import {
  PERIODS,
  filterSummary,
  periodRange,
  toggle,
  type Period,
} from '../workspace/leads/filters';
import { AuditDetails, auditFields } from './AuditDetails';
import styles from './settings.module.css';

const actionLabel = (t: TFunction, action: string) =>
  t(`audit.actions.${action}`, { defaultValue: action });

/** Entries to notice when scanning: data that left or was removed. */
const NOTABLE = new Set([
  'form.deleted',
  'lead.exported',
  'lead.anonymized',
  'location.deleted',
  'member.removed',
  'role.deleted',
  'webhook.created',
  'webhook.deleted',
  'sales.webhook_key_created',
]);

/** The request behind an entry, unless its personal data is gone. */
function leadIdOf(entry: AuditEntry): string | null {
  if (entry.action === 'lead.anonymized') return null;
  const id = entry.entityType === 'lead' ? entry.entityId : entry.metadata?.leadId;
  return typeof id === 'string' ? id : null;
}

/**
 * Name of the object at that time, if the entry recorded one. Requests are customers:
 * their names stay out of the log.
 */
function entityName(entry: AuditEntry): string | null {
  if (entry.memberName) return entry.memberName;
  type Named = { name?: unknown } | null | undefined;
  const { name: own, changes, after, before } = entry.metadata ?? {};
  const name = own ?? (changes as Named)?.name ?? (after as Named)?.name ?? (before as Named)?.name;
  return typeof name === 'string' && name ? name : null;
}

const entityLabel = (t: TFunction, entry: AuditEntry) =>
  entry.entityType
    ? [
        t(`audit.entities.${entry.entityType}`, { defaultValue: entry.entityType }),
        entityName(entry) ?? entry.entityId?.slice(0, 8),
      ]
        .filter(Boolean)
        .join(' · ')
    : t('common.notSet');

export function AuditLog() {
  const { t } = useTranslation();
  const me = useSession();
  const [params, setParams] = useSearchParams();
  const actions = (params.get('action') ?? '')
    .split(',')
    .filter((a) => (AUDIT_ACTIONS as readonly string[]).includes(a));
  const period = PERIODS.find((p) => p === params.get('period')) ?? 'all';
  const members = useMembers(can(me, ['users', 'view']));
  // An unknown person in the URL is not a filter; until the list is there it is left alone.
  const actorParam = params.get('user');
  const actor = members.data?.find((m) => m.userId === actorParam);
  const log = useAuditLog(
    leadsSearch({
      action: actions,
      actorId: actor?.userId,
      ...periodRange({ period, from: '', to: '' }),
    }),
  );
  const roles = useRoles();
  const locations = useLocations();
  const filtered = actions.length > 0 || Boolean(actor) || period !== 'all';
  const set = (key: 'action' | 'user' | 'period', value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  const reset = () => setParams(new URLSearchParams(), { replace: true });
  const [selected, setSelected] = useState<AuditEntry | null>(null);
  const entries = useMemo(() => log.data?.pages.flatMap((p) => p.entries) ?? [], [log.data]);

  const columns = useMemo<Column<AuditEntry>[]>(
    () => [
      {
        id: 'time',
        header: t('audit.time'),
        icon: <IconClock size={14} />,
        cell: (e) => formatTimestamp(e.createdAt),
      },
      {
        id: 'actor',
        header: t('audit.actor'),
        icon: <IconUser size={14} />,
        cell: (e) => e.actor?.name ?? t('audit.system'),
      },
      {
        id: 'action',
        header: t('audit.action'),
        icon: <IconActivity size={14} />,
        cell: (e) =>
          NOTABLE.has(e.action) ? (
            <Badge tone="warning">{actionLabel(t, e.action)}</Badge>
          ) : (
            actionLabel(t, e.action)
          ),
      },
      {
        id: 'entity',
        header: t('audit.entity'),
        icon: <IconBox size={14} />,
        muted: true,
        cell: (e) => entityLabel(t, e),
      },
      {
        id: 'ip',
        header: t('audit.ip'),
        icon: <IconNetwork size={14} />,
        muted: true,
        cell: (e) => e.ip ?? t('common.notSet'),
      },
    ],
    [t],
  );

  const selectedName = selected && entityName(selected);
  const selectedLead = selected && can(me, ['leads', 'view']) ? leadIdOf(selected) : null;

  const toolbar = (
    <>
      <Menu
        label={t('leads.filters.period')}
        trigger={(props) => (
          <Chip
            {...props}
            icon={<IconCalendar size={14} />}
            active={period !== 'all'}
            onRemove={period !== 'all' ? () => set('period', '') : undefined}
            removeLabel={t('leads.filters.clear')}
          >
            {period === 'all' ? t('leads.filters.period') : t(`leads.periods.${period}`)}
          </Chip>
        )}
        items={PERIODS.map((p: Period) => ({
          id: p,
          label: t(`leads.periods.${p}`),
          checked: period === p,
          onSelect: () => set('period', p === 'all' ? '' : p),
        }))}
      />
      {members.data && (
        <Menu
          label={t('audit.actor')}
          trigger={(props) => (
            <Chip
              {...props}
              icon={<IconUser size={14} />}
              active={Boolean(actor)}
              onRemove={actor ? () => set('user', '') : undefined}
              removeLabel={t('leads.filters.clear')}
            >
              {actor?.name ?? t('audit.actor')}
            </Chip>
          )}
          items={members.data.map((m) => ({
            id: m.userId,
            label: m.name,
            checked: actor?.userId === m.userId,
            onSelect: () => set('user', m.userId),
          }))}
        />
      )}
      <Menu
        multiple
        label={t('audit.action')}
        trigger={(props) => (
          <Chip
            {...props}
            icon={<IconActivity size={14} />}
            active={actions.length > 0}
            onRemove={actions.length > 0 ? () => set('action', '') : undefined}
            removeLabel={t('leads.filters.clear')}
          >
            {filterSummary(actions, (a) => actionLabel(t, a), t('audit.action'))}
          </Chip>
        )}
        items={AUDIT_ACTIONS.map((a) => ({
          id: a,
          label: actionLabel(t, a),
          checked: actions.includes(a),
          onSelect: () => set('action', toggle(actions, a as string).join(',')),
        }))}
      />
      {filtered && <Chip onClick={reset}>{t('leads.filters.reset')}</Chip>}
    </>
  );

  return (
    <Page
      title={t('audit.title')}
      icon={<IconHistory size={16} stroke={1.75} />}
      actions={
        <Button
          size="sm"
          icon={<IconRefresh size={14} />}
          loading={log.isRefetching && !log.isFetchingNextPage}
          onClick={() => void log.refetch()}
        >
          {t('audit.refresh')}
        </Button>
      }
      toolbar={toolbar}
    >
      <div className={styles.notice}>
        <Alert tone="info">{t('audit.retention')}</Alert>
      </div>
      <QueryState query={log}>
        {() =>
          entries.length === 0 ? (
            <EmptyState
              icon={<IconHistory size={18} />}
              title={t(filtered ? 'audit.noMatchTitle' : 'audit.emptyTitle')}
              description={t(filtered ? 'audit.noMatchDescription' : 'audit.emptyDescription')}
              action={
                filtered && (
                  <Button size="sm" onClick={reset}>
                    {t('leads.filters.reset')}
                  </Button>
                )
              }
            />
          ) : (
            <>
              <DataTable
                label={t('audit.table')}
                data={entries}
                columns={columns}
                getRowId={(e) => String(e.id)}
                minWidth={800}
                selectedId={selected ? String(selected.id) : null}
                onRowActivate={setSelected}
              />
              {/* The entries stay on screen, so a failed refresh or "load more" needs a word. */}
              {log.isError && (
                <div className={styles.notice}>
                  <Alert tone="error">{errorMessage(t, log.error)}</Alert>
                </div>
              )}
              {log.hasNextPage && (
                <div className={styles.loadMore}>
                  <Button loading={log.isFetchingNextPage} onClick={() => void log.fetchNextPage()}>
                    {t('common.loadMore')}
                  </Button>
                </div>
              )}
            </>
          )
        }
      </QueryState>

      {selected && (
        <Drawer
          open
          onClose={() => setSelected(null)}
          title={actionLabel(t, selected.action)}
          closeLabel={t('common.close')}
        >
          <dl className={styles.details}>
            <dt>{t('audit.time')}</dt>
            <dd>{formatTimestamp(selected.createdAt)}</dd>
            <dt>{t('audit.actor')}</dt>
            <dd>{selected.actor?.name ?? t('audit.system')}</dd>
            <dt>{t('audit.entity')}</dt>
            <dd>
              {selected.entityType
                ? t(`audit.entities.${selected.entityType}`, { defaultValue: selected.entityType })
                : t('common.notSet')}
              {selectedName && ` · ${selectedName}`}
              {selected.entityId && <div className={styles.code}>{selected.entityId}</div>}
              {selectedLead && (
                <Link to={`/leads?lead=${selectedLead}`}>{t('appointments.openLead')}</Link>
              )}
            </dd>
            <dt>{t('audit.ip')}</dt>
            <dd>{selected.ip ?? t('common.notSet')}</dd>
            <dt>{t('audit.userAgent')}</dt>
            <dd>{selected.userAgent ?? t('common.notSet')}</dd>
            <dt>{t('audit.requestId')}</dt>
            <dd>{selected.requestId ?? t('common.notSet')}</dd>
            {auditFields(selected.metadata).length > 0 && (
              <>
                <dt>{t('audit.metadata')}</dt>
                <dd>
                  <AuditDetails
                    entry={selected}
                    members={members.data ?? []}
                    roles={roles.data ?? []}
                    locations={locations.data ?? []}
                  />
                </dd>
              </>
            )}
          </dl>
        </Drawer>
      )}
    </Page>
  );
}

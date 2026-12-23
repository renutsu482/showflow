import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import {
  IconActivity,
  IconBox,
  IconClock,
  IconHistory,
  IconNetwork,
  IconRefresh,
  IconUser,
} from '@tabler/icons-react';
import { Alert, Badge, Button, Drawer, EmptyState } from '@showflow/ui';

import { useAuditLog, useMembers } from '../../api/hooks';
import type { AuditEntry } from '../../api/types';
import { can } from '../../auth/access';
import { useSession } from '../../auth/guards';
import { DataTable, type Column } from '../../components/DataTable';
import { errorMessage } from '../../components/errors';
import { Page } from '../../components/Page';
import { QueryState } from '../../components/QueryState';
import { formatTimestamp } from '../../i18n/format';
import styles from './settings.module.css';

const actionLabel = (t: TFunction, action: string) =>
  t(`audit.actions.${action}`, { defaultValue: action });

/** Entries to notice when scanning: failed sign-ins, and data that left or was removed. */
const NOTABLE = new Set([
  'auth.login_failed',
  'lead.exported',
  'lead.anonymized',
  'location.deleted',
  'member.removed',
  'role.deleted',
]);

/** The request behind an entry, unless its personal data is gone. */
function leadIdOf(entry: AuditEntry): string | null {
  if (entry.action === 'lead.anonymized') return null;
  const id = entry.entityType === 'lead' ? entry.entityId : entry.metadata?.leadId;
  return typeof id === 'string' ? id : null;
}

/**
 * Name of the object at that time, if the entry recorded one. Members and requests are
 * people: their names stay out of the log, current members are looked up.
 */
function entityName(entry: AuditEntry, memberNames: Map<string, string>): string | null {
  if (entry.entityType === 'membership') return memberNames.get(entry.entityId ?? '') ?? null;
  const changes = entry.metadata?.changes as Record<string, unknown> | null | undefined;
  const name = entry.metadata?.name ?? changes?.name;
  return typeof name === 'string' && name ? name : null;
}

const entityLabel = (t: TFunction, entry: AuditEntry, memberNames: Map<string, string>) =>
  entry.entityType
    ? [
        t(`audit.entities.${entry.entityType}`, { defaultValue: entry.entityType }),
        entityName(entry, memberNames) ?? entry.entityId?.slice(0, 8),
      ]
        .filter(Boolean)
        .join(' · ')
    : t('common.notSet');

export function AuditLog() {
  const { t } = useTranslation();
  const me = useSession();
  const log = useAuditLog();
  const members = useMembers(can(me, ['users', 'view']));
  const memberNames = useMemo(
    () => new Map((members.data ?? []).map((m) => [m.id, m.name])),
    [members.data],
  );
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
        cell: (e) => entityLabel(t, e, memberNames),
      },
      {
        id: 'ip',
        header: t('audit.ip'),
        icon: <IconNetwork size={14} />,
        muted: true,
        cell: (e) => e.ip ?? t('common.notSet'),
      },
    ],
    [t, memberNames],
  );

  const selectedName = selected && entityName(selected, memberNames);
  const selectedLead = selected && can(me, ['leads', 'view']) ? leadIdOf(selected) : null;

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
    >
      <div className={styles.notice}>
        <Alert tone="info">{t('audit.retention')}</Alert>
      </div>
      <QueryState query={log}>
        {() =>
          entries.length === 0 ? (
            <EmptyState
              icon={<IconHistory size={18} />}
              title={t('audit.emptyTitle')}
              description={t('audit.emptyDescription')}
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
            {selected.metadata && Object.keys(selected.metadata).length > 0 && (
              <>
                <dt>{t('audit.metadata')}</dt>
                <dd>
                  <pre className={styles.code}>{JSON.stringify(selected.metadata, null, 2)}</pre>
                </dd>
              </>
            )}
          </dl>
        </Drawer>
      )}
    </Page>
  );
}

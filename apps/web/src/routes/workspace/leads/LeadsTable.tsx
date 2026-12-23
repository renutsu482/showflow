import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  IconBuildingStore,
  IconCalendarEvent,
  IconCircleCheck,
  IconClock,
  IconInbox,
  IconProgress,
  IconTag,
  IconUser,
} from '@tabler/icons-react';
import { Button, EmptyState } from '@showflow/ui';
import type { LeadSortField } from '@showflow/shared';

import type { LeadListItem, LeadsPage } from '../../../api/types';
import { DataTable, type Column } from '../../../components/DataTable';
import { formatDateTime, formatNumber } from '../../../i18n/format';
import { NO_FILTERS, type LeadFilters } from './filters';
import { AckBadge, ChannelLabel, LeadName, LeadStatusChip, PreferredTime } from './LeadBits';
import styles from './leads.module.css';

interface Props {
  page: LeadsPage;
  filters: LeadFilters;
  onChange: (patch: Partial<LeadFilters>) => void;
  selectedId: string | null;
  onOpen: (lead: LeadListItem) => void;
  filtered: boolean;
}

export function LeadsTable({ page, filters, onChange, selectedId, onOpen, filtered }: Props) {
  const { t } = useTranslation();

  const columns = useMemo<Column<LeadListItem>[]>(
    () => [
      {
        id: 'name',
        header: t('leads.columns.name'),
        icon: <IconUser size={14} />,
        sortable: true,
        cell: (lead) => <LeadName lead={lead} />,
      },
      {
        id: 'status',
        header: t('leads.columns.status'),
        icon: <IconProgress size={14} />,
        sortable: true,
        cell: (lead) => <LeadStatusChip status={lead.status} />,
      },
      {
        id: 'location',
        header: t('leads.columns.location'),
        icon: <IconBuildingStore size={14} />,
        cell: (lead) => lead.locationName ?? t('common.notSet'),
      },
      {
        id: 'channel',
        header: t('leads.columns.channel'),
        icon: <IconTag size={14} />,
        cell: (lead) => <ChannelLabel channel={lead.channel} type={lead.channelType} />,
      },
      {
        id: 'preferredDate',
        header: t('leads.columns.preferred'),
        icon: <IconCalendarEvent size={14} />,
        sortable: true,
        muted: true,
        cell: (lead) => <PreferredTime lead={lead} />,
      },
      {
        id: 'createdAt',
        header: t('leads.columns.received'),
        icon: <IconClock size={14} />,
        sortable: true,
        muted: true,
        cell: (lead) => formatDateTime(lead.createdAt),
      },
      {
        id: 'ack',
        header: t('leads.columns.ack'),
        icon: <IconCircleCheck size={14} />,
        cell: (lead) => <AckBadge lead={lead} />,
      },
    ],
    [t],
  );

  const pages = Math.max(1, Math.ceil(page.total / page.pageSize));
  // A page past the end (old link, or the list got shorter) goes to the last one.
  const pastEnd = page.leads.length === 0 && page.page > pages;
  useEffect(() => {
    if (pastEnd) onChange({ page: pages });
  }, [pastEnd, pages, onChange]);

  if (pastEnd) return null;
  if (page.leads.length === 0) {
    return (
      <EmptyState
        icon={<IconInbox size={18} />}
        title={filtered ? t('leads.emptyFilteredTitle') : t('leads.emptyTitle')}
        description={filtered ? t('leads.emptyFilteredDescription') : t('leads.emptyDescription')}
        action={
          filtered && (
            <Button size="sm" onClick={() => onChange(NO_FILTERS)}>
              {t('leads.filters.reset')}
            </Button>
          )
        }
      />
    );
  }

  const first = (page.page - 1) * page.pageSize + 1;
  const last = first + page.leads.length - 1;

  return (
    <>
      <DataTable
        label={t('leads.table')}
        data={page.leads}
        columns={columns}
        getRowId={(lead) => lead.id}
        selectedId={selectedId}
        onRowActivate={onOpen}
        minWidth={960}
        sort={{ id: filters.sort, dir: filters.dir }}
        onSortChange={(sort) =>
          onChange({
            sort: sort.id as LeadSortField,
            // A name list starts at A; dates and statuses start with the newest.
            dir: sort.id === 'name' && filters.sort !== 'name' ? 'asc' : sort.dir,
            page: 1,
          })
        }
        sortLabel={(header) => t('leads.sortBy', { column: header })}
      />
      <div className={styles.pager}>
        <span>
          {t('leads.range', {
            first: formatNumber(first),
            last: formatNumber(last),
            total: formatNumber(page.total),
          })}
        </span>
        <span className={styles.pagerButtons}>
          <Button
            size="sm"
            disabled={page.page <= 1}
            onClick={() => onChange({ page: page.page - 1 })}
          >
            {t('leads.previous')}
          </Button>
          <Button
            size="sm"
            disabled={page.page >= pages}
            onClick={() => onChange({ page: page.page + 1 })}
          >
            {t('leads.next')}
          </Button>
        </span>
      </div>
    </>
  );
}

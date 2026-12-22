import { useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  IconBuildingStore,
  IconCalendar,
  IconCalendarEvent,
  IconChartBar,
  IconCircleCheck,
  IconClock,
  IconHash,
  IconInbox,
  IconPercentage,
  IconProgress,
  IconTag,
  IconUser,
} from '@tabler/icons-react';
import {
  CHANNEL_TYPES,
  type OverviewBranchRow,
  type OverviewChannelRow,
  type OverviewRecentLead,
} from '@showflow/shared';
import { Chip, EmptyState, Menu } from '@showflow/ui';

import { useLocations, useOverview } from '../../../api/hooks';
import { can } from '../../../auth/access';
import { useSession } from '../../../auth/guards';
import { DataTable, type Column } from '../../../components/DataTable';
import { Page } from '../../../components/Page';
import { QueryState } from '../../../components/QueryState';
import { formatDate, formatDateTime, formatNumber } from '../../../i18n/format';
import { AckBadge, ChannelLabel, LeadName, LeadStatusChip } from '../leads/LeadBits';
import {
  OVERVIEW_PERIODS,
  overviewRange,
  overviewSearch,
  parseOverviewFilters,
  writeOverviewFilters,
  type OverviewFilters,
} from './filters';
import { Funnel, Kpis, Section, formatMinutes, formatRate, formatRevenue } from './parts';
import styles from './overview.module.css';

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

const rate = (part: number, whole: number) => (whole > 0 ? part / whole : null);

/** Overview dashboard: KPIs, funnel, channels, branches and recent requests. */
export function Overview() {
  const { t } = useTranslation();
  const me = useSession();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => parseOverviewFilters(params), [params]);
  const locations = useLocations();
  const overview = useOverview(overviewSearch(filters));
  const canOpenLeads = can(me, ['leads', 'view']);
  const data = overview.data;

  const onChange = useCallback(
    (patch: Partial<OverviewFilters>) =>
      setParams((current) => writeOverviewFilters({ ...parseOverviewFilters(current), ...patch }), {
        replace: true,
      }),
    [setParams],
  );

  const branchList = locations.data ?? [];
  const range = overviewRange(filters);
  const cohortHint = t('overview.cohortHint');
  const showRevenue = Boolean(data?.kpis.revenue);

  const channelColumns = useMemo<Column<OverviewChannelRow>[]>(
    () => [
      {
        id: 'channel',
        header: t('leads.columns.channel'),
        icon: <IconTag size={14} />,
        cell: (row) => <ChannelLabel channel={row.channel} type={row.channelType} />,
      },
      {
        id: 'requests',
        header: t('overview.kpi.requests'),
        icon: <IconHash size={14} />,
        align: 'end',
        cell: (row) => formatNumber(row.requests),
      },
      {
        id: 'appointments',
        header: t('overview.kpi.appointments'),
        icon: <IconHash size={14} />,
        align: 'end',
        cell: (row) => formatNumber(row.appointments),
      },
      {
        id: 'visited',
        header: t('overview.kpi.visited'),
        icon: <IconHash size={14} />,
        align: 'end',
        cell: (row) => formatNumber(row.visited),
      },
      {
        id: 'sales',
        header: t('overview.kpi.sales'),
        icon: <IconHash size={14} />,
        align: 'end',
        cell: (row) => formatNumber(row.sales),
      },
      {
        id: 'closeRate',
        header: t('overview.kpi.closeRate'),
        icon: <IconPercentage size={14} />,
        align: 'end',
        muted: true,
        cell: (row) => formatRate(rate(row.sales, row.requests)),
      },
      ...(showRevenue
        ? [
            {
              id: 'revenue',
              header: t('overview.kpi.revenue'),
              align: 'end' as const,
              cell: (row: OverviewChannelRow) => formatRevenue(row.revenue),
            },
          ]
        : []),
    ],
    [t, showRevenue],
  );

  const branchColumns = useMemo<Column<OverviewBranchRow>[]>(
    () => [
      {
        id: 'name',
        header: t('leads.columns.location'),
        icon: <IconBuildingStore size={14} />,
        cell: (row) => row.name,
      },
      {
        id: 'requests',
        header: t('overview.kpi.requests'),
        icon: <IconHash size={14} />,
        align: 'end',
        cell: (row) => formatNumber(row.requests),
      },
      {
        id: 'appointments',
        header: t('overview.kpi.appointments'),
        icon: <IconHash size={14} />,
        align: 'end',
        cell: (row) => formatNumber(row.appointments),
      },
      {
        id: 'sales',
        header: t('overview.kpi.sales'),
        icon: <IconHash size={14} />,
        align: 'end',
        cell: (row) => formatNumber(row.sales),
      },
      {
        id: 'response',
        header: t('overview.kpi.response'),
        icon: <IconClock size={14} />,
        align: 'end',
        cell: (row) => formatMinutes(t, row.responseMinutes),
      },
      {
        id: 'inTime',
        header: t('overview.branches.inTime'),
        icon: <IconCircleCheck size={14} />,
        align: 'end',
        cell: (row) => formatRate(row.acknowledgedInTimeRate),
      },
      {
        id: 'escalated',
        header: t('overview.branches.escalated'),
        icon: <IconHash size={14} />,
        align: 'end',
        muted: true,
        cell: (row) => formatNumber(row.escalated),
      },
      ...(showRevenue
        ? [
            {
              id: 'revenue',
              header: t('overview.kpi.revenue'),
              align: 'end' as const,
              cell: (row: OverviewBranchRow) => formatRevenue(row.revenue),
            },
          ]
        : []),
    ],
    [t, showRevenue],
  );

  const recentColumns = useMemo<Column<OverviewRecentLead>[]>(
    () => [
      {
        id: 'name',
        header: t('leads.columns.name'),
        icon: <IconUser size={14} />,
        cell: (lead) => <LeadName lead={lead} />,
      },
      {
        id: 'status',
        header: t('leads.columns.status'),
        icon: <IconProgress size={14} />,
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
        id: 'createdAt',
        header: t('leads.columns.received'),
        icon: <IconCalendarEvent size={14} />,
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

  const toolbar = (
    <div className={styles.filters}>
      <Menu
        label={t('leads.filters.period')}
        trigger={(props) => (
          <Chip {...props} icon={<IconCalendar size={14} />} active>
            {t(`overview.periods.${filters.period}`)}
          </Chip>
        )}
        items={OVERVIEW_PERIODS.map((period) => ({
          id: period,
          label: t(`overview.periods.${period}`),
          checked: filters.period === period,
          // Custom starts from the days currently shown.
          onSelect: () => onChange(period === 'custom' ? { period, ...range } : { period }),
        }))}
      />
      {filters.period === 'custom' && (
        <span className={styles.dates}>
          <input
            type="date"
            aria-label={t('overview.from')}
            value={filters.from}
            max={filters.to}
            onChange={(e) => e.target.value && onChange({ from: e.target.value })}
          />
          –
          <input
            type="date"
            aria-label={t('overview.to')}
            value={filters.to}
            min={filters.from}
            onChange={(e) => e.target.value && onChange({ to: e.target.value })}
          />
        </span>
      )}
      {branchList.length > 1 && (
        <Menu
          label={t('leads.filters.location')}
          trigger={(props) => (
            <Chip
              {...props}
              icon={<IconBuildingStore size={14} />}
              active={filters.locationId.length > 0}
              onRemove={
                filters.locationId.length > 0 ? () => onChange({ locationId: [] }) : undefined
              }
              removeLabel={t('leads.filters.clear')}
            >
              {filters.locationId.length === 0
                ? t('leads.filters.location')
                : filters.locationId.length === 1
                  ? (branchList.find((l) => l.id === filters.locationId[0])?.name ??
                    t('leads.filters.location'))
                  : `${t('leads.filters.location')}: ${filters.locationId.length}`}
            </Chip>
          )}
          items={branchList.map((location) => ({
            id: location.id,
            label: location.name,
            checked: filters.locationId.includes(location.id),
            onSelect: () => onChange({ locationId: toggle(filters.locationId, location.id) }),
          }))}
        />
      )}
      <Menu
        label={t('leads.filters.type')}
        trigger={(props) => (
          <Chip
            {...props}
            icon={<IconTag size={14} />}
            active={filters.channelType.length > 0}
            onRemove={
              filters.channelType.length > 0 ? () => onChange({ channelType: [] }) : undefined
            }
            removeLabel={t('leads.filters.clear')}
          >
            {filters.channelType.length === 0
              ? t('leads.filters.type')
              : filters.channelType.map((type) => t(`channelType.${type}`)).join(', ')}
          </Chip>
        )}
        items={CHANNEL_TYPES.map((type) => ({
          id: type,
          label: t(`channelType.${type}`),
          checked: filters.channelType.includes(type),
          onSelect: () => onChange({ channelType: toggle(filters.channelType, type) }),
        }))}
      />
      {filters.channel && (
        <Chip
          active
          onRemove={() => onChange({ channel: '' })}
          removeLabel={t('leads.filters.clear')}
        >
          {t('overview.channelFilter', { channel: filters.channel })}
        </Chip>
      )}
    </div>
  );

  return (
    <Page
      title={t('nav.overview')}
      icon={<IconChartBar size={16} stroke={1.75} />}
      toolbar={toolbar}
      toolbarEnd={
        <span className={styles.range}>
          {formatDate(`${range.from}T12:00:00Z`)} – {formatDate(`${range.to}T12:00:00Z`)}
        </span>
      }
    >
      <QueryState query={overview}>
        {() =>
          data && (
            <div className={styles.page}>
              <Kpis kpis={data.kpis} cohortHint={cohortHint} />
              <p className={styles.footnote}>
                {t('overview.responseNote', {
                  from: String(data.activeHours.fromHour).padStart(2, '0'),
                  to: String(data.activeHours.toHour).padStart(2, '0'),
                })}
              </p>

              <div className={styles.columns}>
                <Section title={t('overview.funnel')} hint={cohortHint}>
                  <Funnel funnel={data.funnel} />
                </Section>
                <Section title={t('overview.channels')}>
                  {data.channels.length === 0 ? (
                    <p className={styles.empty}>{t('overview.noData')}</p>
                  ) : (
                    <DataTable
                      label={t('overview.channels')}
                      data={data.channels}
                      columns={channelColumns}
                      getRowId={(row) => `${row.channelType}:${row.channel}`}
                      selectedId={
                        filters.channel
                          ? (data.channels
                              .filter((row) => row.channel === filters.channel)
                              .map((row) => `${row.channelType}:${row.channel}`)[0] ?? null)
                          : null
                      }
                      onRowActivate={(row) =>
                        onChange({ channel: filters.channel === row.channel ? '' : row.channel })
                      }
                      minWidth={560}
                    />
                  )}
                </Section>
              </div>

              <Section title={t('overview.branchesTitle')}>
                {data.branches.length === 0 ? (
                  <p className={styles.empty}>{t('overview.noData')}</p>
                ) : (
                  <DataTable
                    label={t('overview.branchesTitle')}
                    data={data.branches}
                    columns={branchColumns}
                    getRowId={(row) => row.locationId}
                    minWidth={720}
                  />
                )}
              </Section>

              <Section title={t('overview.recent')}>
                {data.recent.length === 0 ? (
                  <EmptyState
                    icon={<IconInbox size={18} />}
                    title={t('overview.noRequestsTitle')}
                    description={t('overview.noRequestsDescription')}
                  />
                ) : (
                  <DataTable
                    label={t('overview.recent')}
                    data={data.recent}
                    columns={recentColumns}
                    getRowId={(lead) => lead.id}
                    onRowActivate={
                      canOpenLeads ? (lead) => void navigate(`/leads?lead=${lead.id}`) : undefined
                    }
                    minWidth={760}
                  />
                )}
              </Section>
            </div>
          )
        }
      </QueryState>
    </Page>
  );
}

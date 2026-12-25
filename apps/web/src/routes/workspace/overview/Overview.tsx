import { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  IconBuildingStore,
  IconCalendar,
  IconCalendarEvent,
  IconCategory,
  IconChartBar,
  IconCircleCheck,
  IconClock,
  IconCurrencyEuro,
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
import { Button, Chip, EmptyState, Menu } from '@showflow/ui';

import { useLocations, useOverview } from '../../../api/hooks';
import { can } from '../../../auth/access';
import { useSession } from '../../../auth/guards';
import { DataTable, type Column, type SortState } from '../../../components/DataTable';
import { Page } from '../../../components/Page';
import { QueryState } from '../../../components/QueryState';
import { formatDate, formatDateTime, formatNumber } from '../../../i18n/format';
import { AckBadge, ChannelLabel, channelName, LeadName, LeadStatusChip } from '../leads/LeadBits';
import { filterSummary, toggle } from '../leads/filters';
import {
  OVERVIEW_PERIODS,
  earliestFrom,
  hasOverviewFilters,
  latestTo,
  leadsPath,
  overviewRange,
  overviewSearch,
  parseOverviewFilters,
  writeOverviewFilters,
  type OverviewFilters,
} from './filters';
import {
  FilterButton,
  Funnel,
  Kpis,
  Section,
  formatMinutes,
  formatRate,
  formatRevenue,
} from './parts';
import { Today } from './Today';
import styles from './overview.module.css';

const rate = (part: number, whole: number) => (whole > 0 ? part / whole : null);
const day = (iso: string) => formatDate(`${iso}T12:00:00Z`);

const CHANNEL_VALUES: Record<string, (row: OverviewChannelRow) => number> = {
  requests: (row) => row.requests,
  appointments: (row) => row.appointments,
  visited: (row) => row.visited,
  sales: (row) => row.sales,
  closeRate: (row) => rate(row.sales, row.requests) ?? 0,
};

function sortChannels(rows: OverviewChannelRow[], sort: SortState): OverviewChannelRow[] {
  const value = CHANNEL_VALUES[sort.id]!;
  const sign = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => sign * (value(a) - value(b)));
}

/** Channels shown before "show all": enough for the usual sources, short enough to scan. */
const CHANNEL_ROWS = 8;

/** Overview dashboard: KPIs, funnel, channels, branches and recent requests. */
export function Overview() {
  const { t } = useTranslation();
  const me = useSession();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const locations = useLocations();
  const branchList = useMemo(() => locations.data ?? [], [locations.data]);
  const filters = useMemo(() => {
    const parsed = parseOverviewFilters(params);
    // A branch that no longer exists (or is outside the user's scope) is not a filter.
    const known = locations.data;
    return known
      ? { ...parsed, locationId: parsed.locationId.filter((id) => known.some((l) => l.id === id)) }
      : parsed;
  }, [params, locations.data]);
  const overview = useOverview(overviewSearch(filters));
  const [allChannels, setAllChannels] = useState(false);
  const [channelSort, setChannelSort] = useState<SortState>({ id: 'requests', dir: 'desc' });
  const canOpenLeads = can(me, ['leads', 'view']);
  const data = overview.data;
  // Sorted before the list is cut, so the short list holds the top of that column.
  const channels = useMemo(
    () => sortChannels(data?.channels ?? [], channelSort),
    [data?.channels, channelSort],
  );

  const onChange = useCallback(
    (patch: Partial<OverviewFilters>) =>
      setParams((current) => writeOverviewFilters({ ...parseOverviewFilters(current), ...patch }), {
        replace: true,
      }),
    [setParams],
  );

  const range = overviewRange(filters);
  const cohortHint = t('overview.cohortHint');
  const showRevenue = Boolean(data?.kpis.revenue);
  const canFilterBranches = branchList.length > 1;
  const selectedBranch = filters.locationId.length === 1 ? filters.locationId[0]! : null;
  const { channel: selectedChannel, channelType: selectedTypes } = filters;

  const channelColumns = useMemo<Column<OverviewChannelRow>[]>(
    () => [
      {
        id: 'channel',
        header: t('leads.columns.channel'),
        icon: <IconTag size={14} />,
        cell: (row) => {
          // "google" can be paid and organic; one row is one channel of one type.
          const pressed =
            selectedChannel === row.channel &&
            selectedTypes.length === 1 &&
            selectedTypes[0] === row.channelType;
          return (
            <FilterButton
              pressed={pressed}
              onClick={() =>
                onChange(
                  pressed
                    ? { channel: '' }
                    : { channel: row.channel, channelType: [row.channelType] },
                )
              }
            >
              <ChannelLabel channel={row.channel} type={row.channelType} />
            </FilterButton>
          );
        },
      },
      {
        // In words: the dot's colour alone does not tell paid from organic.
        id: 'type',
        header: t('leads.filters.type'),
        icon: <IconCategory size={14} />,
        muted: true,
        cell: (row) => t(`channelType.${row.channelType}`),
      },
      {
        id: 'requests',
        sortable: true,
        header: t('overview.kpi.requests'),
        icon: <IconHash size={14} />,
        align: 'end',
        cell: (row) => formatNumber(row.requests),
      },
      {
        id: 'appointments',
        sortable: true,
        header: t('overview.kpi.appointments'),
        icon: <IconHash size={14} />,
        align: 'end',
        cell: (row) => formatNumber(row.appointments),
      },
      {
        id: 'visited',
        sortable: true,
        header: t('overview.kpi.visited'),
        icon: <IconHash size={14} />,
        align: 'end',
        cell: (row) => formatNumber(row.visited),
      },
      {
        id: 'sales',
        sortable: true,
        header: t('overview.kpi.sales'),
        icon: <IconHash size={14} />,
        align: 'end',
        cell: (row) => formatNumber(row.sales),
      },
      {
        id: 'closeRate',
        sortable: true,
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
              icon: <IconCurrencyEuro size={14} />,
              align: 'end' as const,
              cell: (row: OverviewChannelRow) => formatRevenue(row.revenue),
            },
          ]
        : []),
    ],
    [t, showRevenue, selectedChannel, selectedTypes, onChange],
  );

  const branchColumns = useMemo<Column<OverviewBranchRow>[]>(
    () => [
      {
        id: 'name',
        header: t('leads.columns.location'),
        icon: <IconBuildingStore size={14} />,
        cell: (row) =>
          canFilterBranches ? (
            <FilterButton
              pressed={selectedBranch === row.locationId}
              onClick={() =>
                onChange({ locationId: selectedBranch === row.locationId ? [] : [row.locationId] })
              }
              title={row.name}
            >
              {row.name}
            </FilterButton>
          ) : (
            <span title={row.name}>{row.name}</span>
          ),
      },
      {
        id: 'requests',
        header: t('overview.kpi.requests'),
        icon: <IconHash size={14} />,
        align: 'end',
        cell: (row) => formatNumber(row.requests),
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
        cell: (row) => (
          <span className={row.escalated > 0 ? styles.alarm : undefined}>
            {formatNumber(row.escalated)}
          </span>
        ),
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
      ...(showRevenue
        ? [
            {
              id: 'revenue',
              header: t('overview.kpi.revenue'),
              icon: <IconCurrencyEuro size={14} />,
              align: 'end' as const,
              cell: (row: OverviewBranchRow) => formatRevenue(row.revenue),
            },
          ]
        : []),
    ],
    [t, showRevenue, canFilterBranches, selectedBranch, onChange],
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
          <Chip {...props} icon={<IconCalendar size={14} />} active={filters.period !== '30d'}>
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
          {/* A typed date can pass min and max; the other end then moves along. */}
          <input
            type="date"
            aria-label={t('overview.from')}
            value={filters.from}
            min={earliestFrom(filters.to)}
            max={filters.to}
            onChange={(e) => {
              const from = e.target.value;
              if (from) onChange({ from, to: from > filters.to ? from : filters.to });
            }}
          />
          –
          <input
            type="date"
            aria-label={t('overview.to')}
            value={filters.to}
            min={filters.from}
            max={latestTo(filters.from)}
            onChange={(e) => {
              const to = e.target.value;
              if (to) onChange({ to, from: to < filters.from ? to : filters.from });
            }}
          />
        </span>
      )}
      {canFilterBranches && (
        <Menu
          multiple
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
              {filterSummary(
                filters.locationId,
                (id) => branchList.find((l) => l.id === id)?.name ?? id,
                t('leads.filters.location'),
              )}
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
        multiple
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
            {filterSummary(
              filters.channelType,
              (type) => t(`channelType.${type}`),
              t('leads.filters.type'),
            )}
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
          {t('overview.channelFilter', {
            channel: channelName(t, filters.channel, filters.channelType),
          })}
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
        <>
          {/* The numbers on screen stay; only their age is flagged. */}
          {overview.isError && data && (
            <span className={styles.refreshFailed} role="status">
              {t('overview.refreshFailed')}
            </span>
          )}
          <span className={styles.range}>
            {day(range.from)} – {day(range.to)}
          </span>
        </>
      }
    >
      <QueryState query={overview}>
        {() =>
          data && (
            // While another period loads, the previous numbers stay but are marked as such.
            <div
              className={styles.page}
              aria-busy={overview.isPlaceholderData || undefined}
              data-stale={overview.isPlaceholderData || undefined}
            >
              <Kpis
                kpis={data.kpis}
                cohortHint={cohortHint}
                openTo={
                  canOpenLeads ? leadsPath(filters, { ack: 'open', repeats: 'hide' }) : undefined
                }
              />
              <p className={styles.footnote}>
                {t('overview.responseNote', {
                  from: String(data.activeHours.fromHour).padStart(2, '0'),
                  to: String(data.activeHours.toHour).padStart(2, '0'),
                })}{' '}
                {t('overview.comparedWith', {
                  from: day(data.range.previousFrom),
                  to: day(data.range.previousTo),
                })}
              </p>

              {data.kpis.requests === 0 ? (
                <>
                  <Today />
                  <EmptyState
                    icon={<IconInbox size={18} />}
                    title={t('overview.noRequestsTitle')}
                    description={t('overview.noRequestsDescription')}
                    action={
                      hasOverviewFilters(filters) ? (
                        <Button
                          size="sm"
                          onClick={() => setParams(new URLSearchParams(), { replace: true })}
                        >
                          {t('overview.resetFilters')}
                        </Button>
                      ) : can(me, ['forms', 'view']) ? (
                        <Link to="/settings/forms">{t('overview.setUpForm')}</Link>
                      ) : undefined
                    }
                  />
                </>
              ) : (
                <>
                  <div className={styles.columns}>
                    <Section title={t('overview.funnel')} hint={cohortHint}>
                      <Funnel funnel={data.funnel} />
                    </Section>
                    <Today />
                  </div>

                  <Section title={t('overview.channels')}>
                    <DataTable
                      label={t('overview.channels')}
                      data={allChannels ? channels : channels.slice(0, CHANNEL_ROWS)}
                      sort={channelSort}
                      onSortChange={setChannelSort}
                      sortLabel={(header) => t('leads.sortBy', { column: header })}
                      columns={channelColumns}
                      getRowId={(row) => `${row.channelType}:${row.channel}`}
                      selectedId={
                        selectedChannel && selectedTypes.length === 1
                          ? `${selectedTypes[0]}:${selectedChannel}`
                          : null
                      }
                      minWidth={640}
                    />
                    {data.channels.length > CHANNEL_ROWS && (
                      <button
                        type="button"
                        className={styles.more}
                        aria-expanded={allChannels}
                        onClick={() => setAllChannels((all) => !all)}
                      >
                        {allChannels
                          ? t('overview.fewerChannels')
                          : t('overview.allChannels', { total: data.channels.length })}
                      </button>
                    )}
                  </Section>

                  <Section title={t('overview.branchesTitle')}>
                    <DataTable
                      label={t('overview.branchesTitle')}
                      data={data.branches}
                      columns={branchColumns}
                      getRowId={(row) => row.locationId}
                      selectedId={selectedBranch}
                      minWidth={800}
                    />
                  </Section>
                </>
              )}

              {data.recent.length > 0 && (
                <Section
                  title={t('overview.recent')}
                  action={
                    canOpenLeads && <Link to={leadsPath(filters)}>{t('overview.showAll')}</Link>
                  }
                >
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
                </Section>
              )}
            </div>
          )
        }
      </QueryState>
    </Page>
  );
}

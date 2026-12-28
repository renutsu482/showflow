import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  IconCalendar,
  IconChartBar,
  IconCurrencyEuro,
  IconDownload,
  IconHash,
  IconInbox,
  IconPercentage,
  IconPrinter,
  IconTag,
} from '@tabler/icons-react';
import {
  REPORT_GROUPS,
  REPORT_INTERVALS,
  toCsv,
  type ReportGroupRow,
  type ReportNumbers,
  type ReportPeriodRow,
} from '@showflow/shared';
import { Button, cx, EmptyState } from '@showflow/ui';

import { useReport } from '../../../api/hooks';
import { useSession } from '../../../auth/guards';
import { DataTable, type Column, type SortState } from '../../../components/DataTable';
import { Page } from '../../../components/Page';
import { QueryState } from '../../../components/QueryState';
import { formatNumber } from '../../../i18n/format';
import { downloadFile } from '../../../lib/download';
import { Toggle } from '../../settings/forms/Toggle';
import { ChannelLabel, channelName } from '../leads/LeadBits';
import {
  hasOverviewFilters,
  overviewRange,
  overviewSearch,
  REPORT_PERIODS,
} from '../overview/filters';
import { FilterChips, useOverviewFilters } from '../overview/FilterChips';
import { formatRate, formatRevenue, Section } from '../overview/parts';
import overviewStyles from '../overview/overview.module.css';
import { formatDay, groupName, MEASURES, parseView, periodName, valueOf } from './format';
import { PeriodChart } from './PeriodChart';
import styles from './reports.module.css';

const DEFAULT_PERIOD = '12m';
/** Rows before "show all"; cut in reports.module.css, so that paper has them all. */
const ROWS = 13;

/** Total of the timeline table, as its last row. */
type TimelineRow = Omit<ReportPeriodRow, 'start'> & { start: string | null };

const sortValue = (row: ReportNumbers, id: string): number =>
  id === 'closeRate'
    ? (row.closeRate ?? -1)
    : valueOf(row, MEASURES.find((m) => m === id) ?? 'requests');

/** Requests to revenue over time and by campaign, channel, branch or interest. */
export function Reports() {
  const { t } = useTranslation();
  const me = useSession();
  const [params, setParams] = useSearchParams();
  const { filters, branches, onChange, reset } = useOverviewFilters(DEFAULT_PERIOD, REPORT_PERIODS);
  const view = parseView(params);
  const { by, interval } = view;
  const report = useReport(`${overviewSearch(filters)}&interval=${interval}`);
  const data = report.data;
  const range = overviewRange(filters);
  const [sort, setSort] = useState<SortState>({ id: 'requests', dir: 'desc' });
  const [allPeriods, setAllPeriods] = useState(false);
  const [allGroups, setAllGroups] = useState(false);

  const setView = (key: 'by' | 'interval' | 'measure', value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set(key, value);
        return next;
      },
      { replace: true },
    );

  const showRevenue = Boolean(data?.totals.revenue);
  const measures = MEASURES.filter((m) => m !== 'revenue' || showRevenue);
  // A link can ask for revenue before there are any sales.
  const measure = measures.includes(view.measure) ? view.measure : 'requests';

  const sign = sort.dir === 'asc' ? 1 : -1;
  const groups = [...(data?.groups[by] ?? [])].sort(
    (a, b) => sign * (sortValue(a, sort.id) - sortValue(b, sort.id)),
  );

  const numberColumns: Column<ReportNumbers>[] = [
    ...(['requests', 'appointments', 'visited', 'sales'] as const).map((id) => ({
      id,
      sortable: true,
      header: t(`overview.kpi.${id}`),
      icon: <IconHash size={14} />,
      align: 'end' as const,
      cell: (row: ReportNumbers) => formatNumber(row[id]),
    })),
    {
      id: 'closeRate',
      sortable: true,
      header: t('overview.kpi.closeRate'),
      icon: <IconPercentage size={14} />,
      align: 'end',
      muted: true,
      cell: (row) => formatRate(row.closeRate),
    },
    ...(showRevenue
      ? [
          {
            id: 'revenue',
            sortable: true,
            header: t('reports.revenue'),
            icon: <IconCurrencyEuro size={14} />,
            align: 'end' as const,
            cell: (row: ReportNumbers) => formatRevenue(row.revenue),
          },
        ]
      : []),
  ];

  // The columns follow the numbers on screen, which can still be those of the last choice.
  const shownInterval = data?.interval ?? interval;
  const timelineColumns: Column<TimelineRow>[] = [
    {
      id: 'start',
      header: t(`reports.${shownInterval}`),
      icon: <IconCalendar size={14} />,
      cell: (row) =>
        row.start === null ? (
          <strong>{t('reports.total')}</strong>
        ) : (
          periodName(t, row.start, shownInterval)
        ),
    },
    ...numberColumns,
  ];
  const groupColumns: Column<ReportGroupRow>[] = [
    {
      id: 'name',
      header: t(`reports.groups.${by}`),
      icon: <IconTag size={14} />,
      cell: (row) =>
        by === 'channel' && row.channel && row.channelType ? (
          <ChannelLabel channel={row.channel} type={row.channelType} />
        ) : (
          <span title={groupName(t, by, row)}>{groupName(t, by, row)}</span>
        ),
    },
    ...(by === 'campaign'
      ? [
          {
            id: 'channel',
            header: t('reports.groups.channel'),
            icon: <IconTag size={14} />,
            cell: (row: ReportGroupRow) =>
              row.channel && row.channelType ? (
                <ChannelLabel channel={row.channel} type={row.channelType} />
              ) : (
                '–'
              ),
          },
        ]
      : []),
    ...(by === 'channel'
      ? [
          {
            id: 'type',
            header: t('leads.filters.type'),
            icon: <IconTag size={14} />,
            muted: true,
            cell: (row: ReportGroupRow) => row.channelType && t(`channelType.${row.channelType}`),
          },
        ]
      : []),
    ...numberColumns,
  ];

  const csvHead = [
    ...(['requests', 'appointments', 'visited', 'sales'] as const).map((id) =>
      t(`overview.kpi.${id}`),
    ),
    t('reports.columns.closeRate'),
    ...(showRevenue ? [t('reports.columns.revenue')] : []),
  ];
  const csvNumbers = (row: ReportNumbers) => [
    row.requests,
    row.appointments,
    row.visited,
    row.sales,
    row.closeRate === null ? null : row.closeRate * 100,
    ...(showRevenue ? [row.revenue?.amount ?? null] : []),
  ];
  const save = (name: string, rows: Parameters<typeof toCsv>[0]) => {
    if (!data) return;
    downloadFile(
      `showflow-${name}-${data.range.from}-${data.range.to}.csv`,
      'text/csv;charset=utf-8',
      toCsv(rows),
    );
  };
  const saveTimeline = (rows: ReportPeriodRow[]) =>
    save(shownInterval, [
      [t(`reports.${shownInterval}`), ...csvHead],
      ...rows.map((row) => [periodName(t, row.start, shownInterval), ...csvNumbers(row)]),
    ]);
  const saveGroups = () =>
    save(by, [
      [
        t(`reports.groups.${by}`),
        ...(by === 'campaign' ? [t('reports.groups.channel')] : []),
        ...(by === 'campaign' || by === 'channel' ? [t('leads.filters.type')] : []),
        ...csvHead,
      ],
      ...groups.map((row) => [
        groupName(t, by, row),
        ...(by === 'campaign' ? [row.channel] : []),
        ...(by === 'campaign' || by === 'channel'
          ? [row.channelType && t(`channelType.${row.channelType}`)]
          : []),
        ...csvNumbers(row),
      ]),
    ]);

  const csvButton = (title: string, onClick: () => void) => (
    <Button
      size="sm"
      className={styles.screenOnly}
      icon={<IconDownload size={14} />}
      aria-label={t('reports.csvFor', { title })}
      onClick={onClick}
      // Never a file with the numbers of another period than the one chosen.
      disabled={report.isPlaceholderData}
    >
      {t('reports.csv')}
    </Button>
  );
  const moreButton = (total: number, all: boolean, setAll: (all: boolean) => void) =>
    total > ROWS && (
      <button
        type="button"
        className={cx(overviewStyles.more, styles.screenOnly)}
        aria-expanded={all}
        onClick={() => setAll(!all)}
      >
        {all ? t('overview.fewerChannels') : t('reports.allRows', { total })}
      </button>
    );

  const days = `${formatDay(range.from)} – ${formatDay(range.to)}`;
  const chosen = [
    me.tenant?.name,
    days,
    ...filters.locationId.map((id) => branches.find((b) => b.id === id)?.name ?? id),
    ...filters.channelType.map((type) => t(`channelType.${type}`)),
    ...(filters.channel
      ? [
          t('overview.channelFilter', {
            channel: channelName(t, filters.channel, filters.channelType),
          }),
        ]
      : []),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Page
      title={t('nav.reports')}
      icon={<IconChartBar size={16} stroke={1.75} />}
      actions={
        <Button
          size="sm"
          className={styles.screenOnly}
          icon={<IconPrinter size={14} />}
          onClick={() => window.print()}
          disabled={!data || report.isPlaceholderData}
        >
          {t('reports.print')}
        </Button>
      }
      toolbar={
        <FilterChips
          filters={filters}
          periods={REPORT_PERIODS}
          defaultPeriod={DEFAULT_PERIOD}
          branches={branches}
          onChange={onChange}
        />
      }
      toolbarEnd={
        <>
          {report.isError && data && (
            <span className={overviewStyles.refreshFailed} role="status">
              {t('overview.refreshFailed')}
            </span>
          )}
          <span className={overviewStyles.range}>{days}</span>
        </>
      }
    >
      <QueryState query={report}>
        {() =>
          data && (
            <div
              className={overviewStyles.page}
              aria-busy={report.isPlaceholderData || undefined}
              data-stale={report.isPlaceholderData || undefined}
            >
              <p className={styles.printHead}>{chosen}</p>
              {data.totals.requests === 0 ? (
                <EmptyState
                  icon={<IconInbox size={18} />}
                  title={t('overview.noRequestsTitle')}
                  description={t('overview.noRequestsDescription')}
                  action={
                    hasOverviewFilters(filters, DEFAULT_PERIOD) && (
                      <Button size="sm" onClick={reset}>
                        {t('overview.resetFilters')}
                      </Button>
                    )
                  }
                />
              ) : (
                <>
                  <p className={styles.note}>{t('reports.note')}</p>
                  <Section
                    title={t('reports.timeline')}
                    action={csvButton(t('reports.timeline'), () => saveTimeline(data.timeline))}
                  >
                    <div className={styles.controls}>
                      <Toggle
                        label={t('reports.measure')}
                        value={measure}
                        options={measures.map((value) => ({
                          value,
                          label:
                            value === 'revenue' ? t('reports.revenue') : t(`overview.kpi.${value}`),
                        }))}
                        onChange={(value) => setView('measure', value)}
                      />
                      <Toggle
                        label={t('reports.interval')}
                        value={interval}
                        options={REPORT_INTERVALS.map((value) => ({
                          value,
                          label: t(`reports.intervals.${value}`),
                        }))}
                        onChange={(value) => setView('interval', value)}
                      />
                    </div>
                    <PeriodChart rows={data.timeline} interval={data.interval} measure={measure} />
                    <div className={allPeriods ? undefined : styles.lastRows}>
                      <DataTable
                        label={t('reports.timelineTable')}
                        data={[...data.timeline, { ...data.totals, start: null }]}
                        columns={timelineColumns}
                        getRowId={(row) => row.start ?? 'total'}
                        minWidth={680}
                      />
                    </div>
                    {moreButton(data.timeline.length, allPeriods, setAllPeriods)}
                  </Section>

                  <Section
                    title={`${t('reports.breakdown')}: ${t(`reports.groups.${by}`)}`}
                    hint={by === 'interest' ? t('reports.interestHint') : undefined}
                    action={csvButton(t(`reports.groups.${by}`), saveGroups)}
                  >
                    <div className={styles.controls}>
                      <Toggle
                        label={t('reports.by')}
                        value={by}
                        options={REPORT_GROUPS.map((value) => ({
                          value,
                          label: t(`reports.groups.${value}`),
                        }))}
                        onChange={(value) => setView('by', value)}
                      />
                    </div>
                    <div className={allGroups ? undefined : styles.firstRows}>
                      <DataTable
                        label={t(`reports.groups.${by}`)}
                        data={groups}
                        columns={groupColumns}
                        sort={sort}
                        onSortChange={setSort}
                        sortLabel={(header) => t('leads.sortBy', { column: header })}
                        getRowId={(row) =>
                          JSON.stringify([row.name, row.other, row.channel, row.channelType])
                        }
                        minWidth={760}
                      />
                    </div>
                    {moreButton(groups.length, allGroups, setAllGroups)}
                  </Section>
                </>
              )}
            </div>
          )
        }
      </QueryState>
    </Page>
  );
}

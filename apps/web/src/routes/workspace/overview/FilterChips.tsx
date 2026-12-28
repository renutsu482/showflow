import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { IconBuildingStore, IconCalendar, IconTag } from '@tabler/icons-react';
import { CHANNEL_TYPES } from '@showflow/shared';
import { Chip, Menu } from '@showflow/ui';

import { useLocations } from '../../../api/hooks';
import type { Location } from '../../../api/types';
import { channelName } from '../leads/LeadBits';
import { filterSummary, toggle } from '../leads/filters';
import {
  earliestFrom,
  latestTo,
  overviewRange,
  parseOverviewFilters,
  writeOverviewFilters,
  type OverviewFilters,
  type OverviewPeriod,
} from './filters';
import styles from './overview.module.css';

const FILTER_KEYS = ['period', 'from', 'to', 'location', 'type', 'channel'];

/** The filters in the URL. Other parameters of the page stay as they are. */
export function useOverviewFilters(
  defaultPeriod: OverviewPeriod,
  periods: readonly OverviewPeriod[],
) {
  const [params, setParams] = useSearchParams();
  const locations = useLocations();
  const branches = useMemo(() => locations.data ?? [], [locations.data]);
  const filters = useMemo(() => {
    const parsed = parseOverviewFilters(params, defaultPeriod, periods);
    // A branch that no longer exists (or is outside the user's scope) is not a filter.
    const known = locations.data;
    return known
      ? { ...parsed, locationId: parsed.locationId.filter((id) => known.some((l) => l.id === id)) }
      : parsed;
  }, [params, locations.data, defaultPeriod, periods]);

  const write = useCallback(
    (update: (current: URLSearchParams) => URLSearchParams) =>
      setParams(
        (current) => {
          const next = update(current);
          for (const [key, value] of current) if (!FILTER_KEYS.includes(key)) next.set(key, value);
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );
  const onChange = useCallback(
    (patch: Partial<OverviewFilters>) =>
      write((current) =>
        writeOverviewFilters(
          { ...parseOverviewFilters(current, defaultPeriod, periods), ...patch },
          defaultPeriod,
        ),
      ),
    [write, defaultPeriod, periods],
  );
  const reset = useCallback(() => write(() => new URLSearchParams()), [write]);

  return { filters, branches, onChange, reset };
}

/** Period, branch and channel type, as on the overview. */
export function FilterChips({
  filters,
  periods,
  defaultPeriod,
  branches,
  onChange,
}: {
  filters: OverviewFilters;
  periods: readonly OverviewPeriod[];
  defaultPeriod: OverviewPeriod;
  branches: Location[];
  onChange: (patch: Partial<OverviewFilters>) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className={styles.filters}>
      <Menu
        label={t('leads.filters.period')}
        trigger={(props) => (
          <Chip
            {...props}
            icon={<IconCalendar size={14} />}
            active={filters.period !== defaultPeriod}
          >
            {t(`overview.periods.${filters.period}`)}
          </Chip>
        )}
        items={periods.map((period) => ({
          id: period,
          label: t(`overview.periods.${period}`),
          checked: filters.period === period,
          // Custom starts from the days currently shown.
          onSelect: () =>
            onChange(period === 'custom' ? { period, ...overviewRange(filters) } : { period }),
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
      {branches.length > 1 && (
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
                (id) => branches.find((l) => l.id === id)?.name ?? id,
                t('leads.filters.location'),
              )}
            </Chip>
          )}
          items={branches.map((location) => ({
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
}

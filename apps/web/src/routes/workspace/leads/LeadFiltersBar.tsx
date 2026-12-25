import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  IconBuildingStore,
  IconBellRinging,
  IconCalendar,
  IconCopy,
  IconProgress,
  IconSearch,
  IconTag,
} from '@tabler/icons-react';
import { CHANNEL_TYPES, LEAD_STATUSES } from '@showflow/shared';
import { Chip, Menu } from '@showflow/ui';

import type { Location } from '../../../api/types';
import { formatDate } from '../../../i18n/format';
import {
  NO_FILTERS,
  PERIODS,
  activeFilterCount,
  filterSummary as summary,
  toggle,
  type LeadFilters,
} from './filters';
import { channelName } from './LeadBits';
import styles from './leads.module.css';

interface Props {
  filters: LeadFilters;
  onChange: (patch: Partial<LeadFilters>) => void;
  locations: Location[];
  /** Board columns are the statuses; filtering them there makes no sense. */
  showStatus: boolean;
}

/** Filter chips of the view toolbar. Every change goes back to page 1. */
export function LeadFiltersBar({ filters, onChange, locations, showStatus }: Props) {
  const { t } = useTranslation();
  const [search, setSearch] = useState(filters.q);
  // The URL changed without typing (back button, reset): the box follows it.
  const [applied, setApplied] = useState(filters.q);
  if (applied !== filters.q) {
    setApplied(filters.q);
    setSearch(filters.q);
  }

  // Search applies after a short pause in typing.
  useEffect(() => {
    if (search === filters.q) return;
    const timer = setTimeout(() => onChange({ q: search, page: 1 }), 300);
    return () => clearTimeout(timer);
  }, [search, filters.q, onChange]);

  const locationName = (id: string) => locations.find((l) => l.id === id)?.name ?? id;

  return (
    <div className={styles.filters}>
      <label className={styles.search}>
        <IconSearch size={14} aria-hidden />
        <input
          type="search"
          value={search}
          placeholder={t('leads.filters.search')}
          aria-label={t('leads.filters.search')}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>

      {showStatus && (
        <Menu
          multiple
          label={t('leads.filters.status')}
          trigger={(props) => (
            <Chip
              {...props}
              icon={<IconProgress size={14} />}
              active={filters.status.length > 0}
              onRemove={
                filters.status.length > 0 ? () => onChange({ status: [], page: 1 }) : undefined
              }
              removeLabel={t('leads.filters.clear')}
            >
              {summary(filters.status, (s) => t(`leadStatus.${s}`), t('leads.filters.status'))}
            </Chip>
          )}
          items={LEAD_STATUSES.map((status) => ({
            id: status,
            label: t(`leadStatus.${status}`),
            checked: filters.status.includes(status),
            onSelect: () => onChange({ status: toggle(filters.status, status), page: 1 }),
          }))}
        />
      )}

      {locations.length > 1 && (
        <Menu
          multiple
          label={t('leads.filters.location')}
          trigger={(props) => (
            <Chip
              {...props}
              icon={<IconBuildingStore size={14} />}
              active={filters.locationId.length > 0}
              onRemove={
                filters.locationId.length > 0
                  ? () => onChange({ locationId: [], page: 1 })
                  : undefined
              }
              removeLabel={t('leads.filters.clear')}
            >
              {summary(filters.locationId, locationName, t('leads.filters.location'))}
            </Chip>
          )}
          items={locations.map((location) => ({
            id: location.id,
            label: location.name,
            checked: filters.locationId.includes(location.id),
            onSelect: () =>
              onChange({ locationId: toggle(filters.locationId, location.id), page: 1 }),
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
              filters.channelType.length > 0
                ? () => onChange({ channelType: [], page: 1 })
                : undefined
            }
            removeLabel={t('leads.filters.clear')}
          >
            {summary(filters.channelType, (v) => t(`channelType.${v}`), t('leads.filters.type'))}
          </Chip>
        )}
        items={CHANNEL_TYPES.map((type) => ({
          id: type,
          label: t(`channelType.${type}`),
          checked: filters.channelType.includes(type),
          onSelect: () => onChange({ channelType: toggle(filters.channelType, type), page: 1 }),
        }))}
      />

      <Menu
        label={t('leads.filters.period')}
        trigger={(props) => (
          <Chip
            {...props}
            icon={<IconCalendar size={14} />}
            active={filters.period !== 'all'}
            onRemove={
              filters.period !== 'all' ? () => onChange({ period: 'all', page: 1 }) : undefined
            }
            removeLabel={t('leads.filters.clear')}
          >
            {filters.period === 'all'
              ? t('leads.filters.period')
              : filters.period === 'custom'
                ? `${formatDate(`${filters.from}T12:00:00Z`)} – ${formatDate(`${filters.to}T12:00:00Z`)}`
                : t(`leads.periods.${filters.period}`)}
          </Chip>
        )}
        items={PERIODS.map((period) => ({
          id: period,
          label: t(`leads.periods.${period}`),
          checked: filters.period === period,
          onSelect: () => onChange({ period, page: 1 }),
        }))}
      />

      {/* Set by a dashboard link; here it can only be removed. */}
      {filters.channel && (
        <Chip
          icon={<IconTag size={14} />}
          active
          onRemove={() => onChange({ channel: '', page: 1 })}
          removeLabel={t('leads.filters.clear')}
        >
          {t('overview.channelFilter', {
            channel: channelName(t, filters.channel, filters.channelType),
          })}
        </Chip>
      )}

      <Chip
        icon={<IconBellRinging size={14} />}
        active={filters.open}
        aria-pressed={filters.open}
        onClick={() => onChange({ open: !filters.open, page: 1 })}
      >
        {t('leads.filters.open')}
      </Chip>

      <Chip
        icon={<IconCopy size={14} />}
        active={filters.hideRepeats}
        aria-pressed={filters.hideRepeats}
        onClick={() => onChange({ hideRepeats: !filters.hideRepeats, page: 1 })}
      >
        {t('leads.filters.hideRepeats')}
      </Chip>

      {activeFilterCount(filters) > 0 && (
        <Chip onClick={() => onChange(NO_FILTERS)}>{t('leads.filters.reset')}</Chip>
      )}
    </div>
  );
}

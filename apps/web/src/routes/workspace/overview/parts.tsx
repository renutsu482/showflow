import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { IconTrendingDown, IconTrendingUp } from '@tabler/icons-react';
import {
  CHANNEL_TYPES,
  type Overview,
  type OverviewKpis,
  type OverviewRevenue,
} from '@showflow/shared';
import { InfoTip, cx } from '@showflow/ui';

import { formatCurrency, formatNumber, formatPercent } from '../../../i18n/format';
import styles from './overview.module.css';

/** "12 Min." or "1 Std. 5 Min."; active minutes, so never days. */
export function formatMinutes(t: TFunction, minutes: number | null): string {
  if (minutes === null) return '–';
  const rounded = Math.round(minutes);
  if (rounded < 60) return t('overview.minutes', { count: rounded });
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  return rest === 0
    ? t('overview.hours', { count: hours })
    : `${t('overview.hours', { count: hours })} ${t('overview.minutes', { count: rest })}`;
}

export const formatRate = (value: number | null) => (value === null ? '–' : formatPercent(value));

export const formatRevenue = (revenue: OverviewRevenue | null) =>
  revenue ? formatCurrency(revenue.amount, revenue.currency) : '–';

export function Section({
  title,
  hint,
  action,
  children,
  className,
}: {
  title: string;
  /** Explanation behind an "i" button next to the title. */
  hint?: ReactNode;
  /** Link or button at the right end of the header. */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const { t } = useTranslation();
  const headingId = useId();
  return (
    <section className={cx(styles.section, className)} aria-labelledby={headingId}>
      <header className={styles.sectionHeader}>
        <h2 id={headingId}>{title}</h2>
        {hint && <InfoTip label={t('overview.hintFor', { title })}>{hint}</InfoTip>}
        {action && <span className={styles.sectionAction}>{action}</span>}
      </header>
      {children}
    </section>
  );
}

/** A table cell that sets a filter: a real button, so it is announced and reachable as one. */
export function FilterButton({
  pressed,
  onClick,
  title,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  title?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={styles.filterButton}
      aria-pressed={pressed}
      onClick={onClick}
      title={title}
    >
      {children}
    </button>
  );
}

interface Delta {
  text: string;
  /** Better or worse; the icon shows whether the number rose or fell. */
  tone: 'up' | 'down' | 'flat';
  rising: boolean;
}

/** Change against the previous period; `lowerIsBetter` flips the tone, not the sign. */
function delta(
  t: TFunction,
  current: number | null,
  previous: number | null,
  mode: 'relative' | 'points',
  lowerIsBetter = false,
): Delta | null {
  if (current === null || previous === null) return null;
  if (mode === 'relative' && previous === 0) return null;
  const raw = mode === 'relative' ? (current - previous) / previous : current - previous;
  // Rounded to what is shown (one decimal of a percent), so "+0 %" is never green or red.
  const change = Math.round(raw * 1000) / 1000;
  const sign = change > 0 ? '+' : '';
  const text =
    mode === 'relative'
      ? `${sign}${formatPercent(change)}`
      : `${sign}${formatNumber(Math.round(change * 1000) / 10)} ${t('overview.points')}`;
  const better = lowerIsBetter ? change < 0 : change > 0;
  return { text, tone: change === 0 ? 'flat' : better ? 'up' : 'down', rising: change > 0 };
}

function Kpi({
  label,
  value,
  change,
  hint,
  note,
  to,
  hero,
}: {
  label: string;
  value: string;
  change?: Delta | null;
  hint?: ReactNode;
  note?: string;
  /** Makes the number a link to the records behind it. */
  to?: string;
  hero?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className={cx(styles.kpi, hero && styles.hero)}>
      <dt className={styles.kpiLabel}>
        {label}
        {hint && <InfoTip label={t('overview.hintFor', { title: label })}>{hint}</InfoTip>}
      </dt>
      <dd className={styles.kpiValue}>
        {to ? (
          <Link to={to} className={cx(styles.kpiNumber, styles.kpiLink)}>
            {value}
          </Link>
        ) : (
          <span className={styles.kpiNumber}>{value}</span>
        )}
        {change && (
          <span
            className={styles.delta}
            data-tone={change.tone}
            title={
              change.tone === 'flat'
                ? undefined
                : t(change.tone === 'up' ? 'overview.better' : 'overview.worse')
            }
          >
            {change.tone !== 'flat' &&
              (change.rising ? (
                <IconTrendingUp size={14} aria-hidden />
              ) : (
                <IconTrendingDown size={14} aria-hidden />
              ))}
            {change.text}
            <span className="sf-visually-hidden">
              {' '}
              {change.tone === 'up' && `${t('overview.better')}, `}
              {change.tone === 'down' && `${t('overview.worse')}, `}
              {t('overview.vsPrevious')}
            </span>
          </span>
        )}
        {note && <span className={styles.kpiNote}>{note}</span>}
      </dd>
    </div>
  );
}

export function Kpis({
  kpis,
  cohortHint,
  openTo,
}: {
  kpis: OverviewKpis;
  cohortHint: string;
  /** Where the open, unacknowledged requests can be worked on. */
  openTo?: string;
}) {
  const { t } = useTranslation();
  const p = kpis.previous;
  return (
    <dl className={styles.kpis}>
      {/* Hidden until sales are imported; the response already carries the field. */}
      {kpis.revenue && (
        <Kpi hero label={t('overview.kpi.revenue')} value={formatRevenue(kpis.revenue)} />
      )}
      <Kpi
        label={t('overview.kpi.requests')}
        value={formatNumber(kpis.requests)}
        change={delta(t, kpis.requests, p.requests, 'relative')}
      />
      {/* Next to the requests: what still needs an answer comes before the volume figures. */}
      <Kpi
        label={t('overview.kpi.open')}
        value={formatNumber(kpis.openUnacknowledged)}
        to={kpis.openUnacknowledged > 0 ? openTo : undefined}
      />
      <Kpi
        label={t('overview.kpi.appointments')}
        value={formatNumber(kpis.appointments)}
        change={delta(t, kpis.appointments, p.appointments, 'relative')}
      />
      <Kpi
        label={t('overview.kpi.visited')}
        value={formatNumber(kpis.visited)}
        change={delta(t, kpis.visited, p.visited, 'relative')}
      />
      <Kpi
        label={t('overview.kpi.sales')}
        value={formatNumber(kpis.sales)}
        change={delta(t, kpis.sales, p.sales, 'relative')}
      />
      <Kpi
        label={t('overview.kpi.closeRate')}
        value={formatRate(kpis.closeRate)}
        change={delta(t, kpis.closeRate, p.closeRate, 'points')}
        hint={cohortHint}
      />
      <Kpi
        label={t('overview.kpi.response')}
        value={formatMinutes(t, kpis.responseMinutes)}
        change={delta(t, kpis.responseMinutes, p.responseMinutes, 'relative', true)}
        note={t('overview.median')}
      />
    </dl>
  );
}

/** Requests to sales, each bar split by paid, organic and direct. */
export function Funnel({ funnel }: { funnel: Overview['funnel'] }) {
  const { t } = useTranslation();
  const top = funnel[0]?.total ?? 0;
  return (
    <div className={styles.funnel}>
      <div className={styles.funnelHead} aria-hidden>
        <ul className={styles.legend}>
          {CHANNEL_TYPES.map((type) => (
            <li key={type}>
              <span className={styles.swatch} data-type={type} />
              {t(`channelType.${type}`)}
            </li>
          ))}
        </ul>
        {/* Names the percentage column: it is not the close rate of the KPI row. */}
        <span>% {t('overview.ofPreviousStage')}</span>
      </div>
      <ol className={styles.stages}>
        {funnel.map((stage, index) => {
          const before = index > 0 ? funnel[index - 1]!.total : null;
          const rate = before ? stage.total / before : null;
          return (
            <li key={stage.stage} className={styles.stage}>
              <span className={styles.stageLabel}>{t(`overview.kpi.${stage.stage}`)}</span>
              <span className={styles.bar} aria-hidden>
                {CHANNEL_TYPES.map((type) =>
                  stage.byType[type] > 0 && top > 0 ? (
                    <span
                      key={type}
                      className={styles.segment}
                      data-type={type}
                      style={{ width: `${(stage.byType[type] / top) * 100}%` }}
                    />
                  ) : null,
                )}
              </span>
              <span className={styles.stageTotal}>{formatNumber(stage.total)}</span>
              <span className={styles.stageRate}>
                {rate === null ? '' : formatPercent(rate)}
                {rate !== null && (
                  <span className="sf-visually-hidden"> {t('overview.ofPreviousStage')}</span>
                )}
              </span>
              {/* In text, because the segment colours alone do not carry the numbers. */}
              <span className={styles.breakdown}>
                {CHANNEL_TYPES.map(
                  (type) => `${t(`channelType.${type}`)}: ${formatNumber(stage.byType[type])}`,
                ).join(', ')}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

import type { ReactNode } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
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
  children,
  className,
}: {
  title: string;
  /** Explanation behind an "i" button next to the title. */
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <section className={cx(styles.section, className)} aria-label={title}>
      <header className={styles.sectionHeader}>
        <h2>{title}</h2>
        {hint && <InfoTip label={t('overview.hintFor', { title })}>{hint}</InfoTip>}
      </header>
      {children}
    </section>
  );
}

interface Delta {
  text: string;
  tone: 'up' | 'down' | 'flat';
}

/** Change against the previous period; `lowerIsBetter` flips the colour, not the sign. */
function delta(
  current: number | null,
  previous: number | null,
  mode: 'relative' | 'points',
  lowerIsBetter = false,
): Delta | null {
  if (current === null || previous === null) return null;
  if (mode === 'relative' && previous === 0) return null;
  const change = mode === 'relative' ? (current - previous) / previous : current - previous;
  const sign = change > 0 ? '+' : '';
  const text =
    mode === 'relative'
      ? `${sign}${formatPercent(change)}`
      : `${sign}${formatNumber(Math.round(change * 1000) / 10)} PP`;
  const better = lowerIsBetter ? change < 0 : change > 0;
  return { text, tone: change === 0 ? 'flat' : better ? 'up' : 'down' };
}

function Kpi({
  label,
  value,
  change,
  hint,
  note,
}: {
  label: string;
  value: string;
  change?: Delta | null;
  hint?: ReactNode;
  note?: string;
}) {
  const { t } = useTranslation();
  return (
    <div className={styles.kpi}>
      <dt className={styles.kpiLabel}>
        {label}
        {hint && <InfoTip label={t('overview.hintFor', { title: label })}>{hint}</InfoTip>}
      </dt>
      <dd className={styles.kpiValue}>
        <span className={styles.kpiNumber}>{value}</span>
        {change && (
          <span className={styles.delta} data-tone={change.tone} title={t('overview.vsPrevious')}>
            {change.text}
            <span className="sf-visually-hidden"> {t('overview.vsPrevious')}</span>
          </span>
        )}
        {note && <span className={styles.kpiNote}>{note}</span>}
      </dd>
    </div>
  );
}

export function Kpis({ kpis, cohortHint }: { kpis: OverviewKpis; cohortHint: string }) {
  const { t } = useTranslation();
  const p = kpis.previous;
  return (
    <dl className={styles.kpis}>
      <Kpi
        label={t('overview.kpi.requests')}
        value={formatNumber(kpis.requests)}
        change={delta(kpis.requests, p.requests, 'relative')}
      />
      <Kpi
        label={t('overview.kpi.appointments')}
        value={formatNumber(kpis.appointments)}
        change={delta(kpis.appointments, p.appointments, 'relative')}
      />
      <Kpi
        label={t('overview.kpi.visited')}
        value={formatNumber(kpis.visited)}
        change={delta(kpis.visited, p.visited, 'relative')}
      />
      <Kpi
        label={t('overview.kpi.sales')}
        value={formatNumber(kpis.sales)}
        change={delta(kpis.sales, p.sales, 'relative')}
      />
      <Kpi
        label={t('overview.kpi.closeRate')}
        value={formatRate(kpis.closeRate)}
        change={delta(kpis.closeRate, p.closeRate, 'points')}
        hint={cohortHint}
      />
      {/* Hidden until sales are imported; the response already carries the field. */}
      {kpis.revenue && (
        <Kpi label={t('overview.kpi.revenue')} value={formatRevenue(kpis.revenue)} />
      )}
      <Kpi
        label={t('overview.kpi.response')}
        value={formatMinutes(t, kpis.responseMinutes)}
        change={delta(kpis.responseMinutes, p.responseMinutes, 'relative', true)}
        note={t('overview.median')}
      />
      <Kpi label={t('overview.kpi.open')} value={formatNumber(kpis.openUnacknowledged)} />
    </dl>
  );
}

/** Requests to sales, each bar split by paid, organic and direct. */
export function Funnel({ funnel }: { funnel: Overview['funnel'] }) {
  const { t } = useTranslation();
  const top = funnel[0]?.total ?? 0;
  return (
    <div className={styles.funnel}>
      <ul className={styles.legend} aria-hidden>
        {CHANNEL_TYPES.map((type) => (
          <li key={type}>
            <span className={styles.swatch} data-type={type} />
            {t(`channelType.${type}`)}
          </li>
        ))}
      </ul>
      <ol className={styles.stages}>
        {funnel.map((stage, index) => {
          const before = index > 0 ? funnel[index - 1]!.total : null;
          const rate = before ? stage.total / before : null;
          return (
            <li key={stage.stage} className={styles.stage}>
              <span className={styles.stageLabel}>{t(`overview.stage.${stage.stage}`)}</span>
              <span className={styles.bar} aria-hidden>
                {CHANNEL_TYPES.map((type) =>
                  stage.byType[type] > 0 && top > 0 ? (
                    <span
                      key={type}
                      className={styles.segment}
                      data-type={type}
                      style={{ width: `${(stage.byType[type] / top) * 100}%` }}
                      title={`${t(`channelType.${type}`)}: ${formatNumber(stage.byType[type])}`}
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
              <span className="sf-visually-hidden">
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

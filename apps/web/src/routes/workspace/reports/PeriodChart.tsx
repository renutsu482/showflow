import { useTranslation } from 'react-i18next';
import type { ReportInterval, ReportPeriodRow } from '@showflow/shared';

import { formatCurrency, formatNumber } from '../../../i18n/format';
import { axisTicks, periodName, periodTick, valueOf, type Measure } from './format';
import styles from './reports.module.css';

/** Columns shown with a label each; with more, only some get one. */
const MAX_LABELS = 14;

/**
 * One figure per month or week. Hidden from screen readers: the table right below has the same
 * numbers and more.
 */
export function PeriodChart({
  rows,
  interval,
  measure,
}: {
  rows: ReportPeriodRow[];
  interval: ReportInterval;
  measure: Measure;
}) {
  const { t } = useTranslation();
  const values = rows.map((row) => valueOf(row, measure));
  const format = measure === 'revenue' ? (v: number) => formatCurrency(v) : formatNumber;
  const highest = Math.max(0, ...values);
  const ticks = axisTicks(highest);
  const top = ticks.at(-1)!;
  const peak = highest > 0 ? values.indexOf(highest) : -1;
  const every = Math.ceil(rows.length / MAX_LABELS);

  return (
    <div className={styles.chart} aria-hidden>
      <div className={styles.axis}>
        {ticks.map((tick) => (
          <span key={tick} style={{ bottom: `${(tick / top) * 100}%` }}>
            {formatNumber(tick)}
            {measure === 'revenue' && ' €'}
          </span>
        ))}
      </div>
      <div className={styles.plot}>
        {ticks.map((tick) => (
          <span key={tick} className={styles.grid} style={{ bottom: `${(tick / top) * 100}%` }} />
        ))}
        {rows.map((row, i) => (
          <div
            key={row.start}
            className={styles.slot}
            data-edge={
              i < rows.length / 4 ? 'start' : i >= (rows.length * 3) / 4 ? 'end' : undefined
            }
          >
            <span
              className={styles.column}
              style={{ height: `${(Math.max(0, values[i]!) / top) * 100}%` }}
            >
              {i === peak && <span className={styles.peak}>{format(values[i]!)}</span>}
            </span>
            <span className={styles.tip}>
              <strong>{format(values[i]!)}</strong> {periodName(t, row.start, interval)}
            </span>
            {i % every === 0 && (
              <span className={styles.tick} data-minor={(i / every) % 2 === 1 || undefined}>
                {periodTick(row.start, interval)}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * German formats everywhere (CLAUDE.md: Locale), independent of the UI
 * language: 1.234,56 €, 21.12.2026, 24h time, Europe/Berlin unless a branch has another zone.
 */
const LOCALE = 'de-DE';
export const TIME_ZONE = 'Europe/Berlin';

const dateFormat = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const dateTimeOptions: Intl.DateTimeFormatOptions = {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
};

const timestampFormat = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  dateStyle: 'medium',
  timeStyle: 'medium',
});

const numberFormat = new Intl.NumberFormat(LOCALE);

const toDate = (value: Date | string) => (typeof value === 'string' ? new Date(value) : value);

export const formatDate = (value: Date | string) => dateFormat.format(toDate(value));

/** Appointments are shown in the zone of their branch, everything else in Berlin time. */
export const formatDateTime = (value: Date | string, timeZone = TIME_ZONE) =>
  new Intl.DateTimeFormat(LOCALE, { ...dateTimeOptions, timeZone }).format(toDate(value));

/** With seconds, for logs. */
export const formatTimestamp = (value: Date | string) => timestampFormat.format(toDate(value));

export const formatNumber = (value: number) => numberFormat.format(value);

export function formatCurrency(value: number, currency = 'EUR'): string {
  return new Intl.NumberFormat(LOCALE, { style: 'currency', currency }).format(value);
}

const percentFormat = new Intl.NumberFormat(LOCALE, { style: 'percent', maximumFractionDigits: 1 });

/** Share between 0 and 1 as "12,5 %". */
export const formatPercent = (value: number) => percentFormat.format(value);

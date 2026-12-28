/**
 * What a branch's country decides: time zones, and how days and times are written.
 * Imports nothing, so the widget can use it.
 */

/** Time zones to choose from by country; the first one is the default. */
export const COUNTRY_ZONES: Record<string, readonly string[]> = {
  DE: ['Europe/Berlin'],
  AT: ['Europe/Vienna'],
  CH: ['Europe/Zurich'],
  US: [
    'America/New_York',
    'America/Chicago',
    'America/Denver',
    'America/Phoenix',
    'America/Los_Angeles',
    'America/Anchorage',
    'Pacific/Honolulu',
  ],
  CA: [
    'America/Toronto',
    'America/Winnipeg',
    'America/Edmonton',
    'America/Vancouver',
    'America/Halifax',
    'America/St_Johns',
  ],
  GB: ['Europe/London'],
  ES: ['Europe/Madrid', 'Atlantic/Canary'],
};

/** ISO days (Monday is 1) and local times customers may wish for. */
export const DEFAULT_WISH_DAYS = [1, 2, 3, 4, 5, 6];
export const DEFAULT_WISH_TIMES = ['10:00', '12:00', '14:00', '16:00'];
export const MAX_WISH_TIMES = 24;

const FORMATS: Record<string, string> = { US: 'en-US', CA: 'en-CA', GB: 'en-GB', ES: 'es-ES' };
const HOUR12 = ['US', 'CA'];

export const formatOf = (country: string): string => FORMATS[country] ?? 'de-DE';

/** How a country writes the time of day, in whatever language. */
export const timeOptions = (country: string): Intl.DateTimeFormatOptions =>
  HOUR12.includes(country)
    ? { hour: 'numeric', minute: '2-digit', hourCycle: 'h12' }
    : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };

/** The day of a moment in a zone, in the numeric format of the country. */
export const branchDay = (at: Date, timeZone: string, country: string): string =>
  new Intl.DateTimeFormat(formatOf(country), {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(at);

/** "2026-12-28" in the numeric format of the country. */
export const branchDate = (day: string, country: string): string =>
  branchDay(new Date(`${day}T00:00:00Z`), 'UTC', country);

/** ICU puts a narrow space before AM and PM, which some mail programs cannot show. */
const plainSpaces = (text: string) => text.replace(/\u202f/g, ' ');

/** The time of day of a moment in a zone, as people in the country write it. */
export const branchClock = (at: Date, timeZone: string, country: string): string =>
  plainSpaces(
    new Intl.DateTimeFormat(formatOf(country), { timeZone, ...timeOptions(country) }).format(at),
  );

/** "15:00" as people in the country write it. */
export const branchTime = (time: string, country: string): string =>
  branchClock(new Date(`2000-01-01T${time}:00Z`), 'UTC', country);

/** Day and time of a moment in the zone and format of a branch. */
export const branchDateTime = (at: Date, timeZone: string, country: string): string =>
  `${branchDay(at, timeZone, country)}, ${branchClock(at, timeZone, country)}`;

/** Times customers may wish for on a day. */
export function wishTimes(
  branch: { wishDays: number[]; wishTimes: string[] },
  day: string,
): string[] {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
  return branch.wishDays.includes(weekday) ? branch.wishTimes : [];
}

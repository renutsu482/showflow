/**
 * Time zone arithmetic for active hours, without a date library: the offset of a zone at an
 * instant comes from Intl, which also handles daylight saving time.
 */

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

export function localParts(date: Date, timeZone: string): LocalParts & { second: number } {
  const parts = Object.fromEntries(
    formatter(timeZone)
      .formatToParts(date)
      .filter((p) => p.type !== 'literal')
      .map((p) => [p.type, Number(p.value)]),
  ) as Record<string, number>;
  return {
    year: parts.year!,
    month: parts.month!,
    day: parts.day!,
    hour: parts.hour!,
    minute: parts.minute!,
    second: parts.second!,
  };
}

/** Offset of the zone from UTC at `date`, in milliseconds (Berlin in winter: +3 600 000). */
function offsetAt(date: Date, timeZone: string): number {
  const p = localParts(date, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * The instant at a local wall-clock time. Hours that do not exist (spring forward) move
 * forward by the gap.
 */
export function zonedTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const first = guess - offsetAt(new Date(guess), timeZone);
  const second = guess - offsetAt(new Date(first), timeZone);
  return new Date(second);
}

/** Local calendar date plus `days`, as year, month and day. */
function shiftDay(p: LocalParts, days: number) {
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + days));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

export interface ActiveHours {
  timeZone: string;
  /** First active hour, e.g. 8. */
  fromHour: number;
  /** End of the active hours (exclusive), e.g. 20. */
  toHour: number;
}

/** `now` if it is inside the active hours, otherwise the start of the next active period. */
export function nextActiveTime(now: Date, hours: ActiveHours): Date {
  const p = localParts(now, hours.timeZone);
  if (p.hour >= hours.fromHour && p.hour < hours.toHour) return now;
  const day = p.hour < hours.fromHour ? shiftDay(p, 0) : shiftDay(p, 1);
  return zonedTime(day.year, day.month, day.day, hours.fromHour, 0, hours.timeZone);
}

/**
 * Adds minutes that only count inside the active hours: 15 minutes from 19:55 end at
 * 08:10 the next morning.
 */
export function addActiveMinutes(now: Date, minutes: number, hours: ActiveHours): Date {
  let at = nextActiveTime(now, hours);
  let remaining = minutes * 60_000;
  for (;;) {
    const p = localParts(at, hours.timeZone);
    const end = zonedTime(p.year, p.month, p.day, hours.toHour, 0, hours.timeZone);
    const available = end.getTime() - at.getTime();
    if (remaining <= available) return new Date(at.getTime() + remaining);
    remaining -= available;
    at = nextActiveTime(end, hours);
  }
}

/**
 * The active hours of a branch. Escalation and the overview's response time both use this,
 * so "in time" means the same in the notification and in the report.
 */
export function activeHours(
  env: { NOTIFY_ACTIVE_FROM_HOUR: number; NOTIFY_ACTIVE_TO_HOUR: number },
  timeZone: string,
): ActiveHours {
  return { timeZone, fromHour: env.NOTIFY_ACTIVE_FROM_HOUR, toHour: env.NOTIFY_ACTIVE_TO_HOUR };
}

/**
 * Minutes between two instants that fall inside the active hours: a request from 23:10
 * that is acknowledged at 08:05 took 5 minutes.
 */
export function activeMinutesBetween(start: Date, end: Date, hours: ActiveHours): number {
  let at = nextActiveTime(start, hours);
  let total = 0;
  while (at < end) {
    const p = localParts(at, hours.timeZone);
    const close = zonedTime(p.year, p.month, p.day, hours.toHour, 0, hours.timeZone);
    total += Math.min(close.getTime(), end.getTime()) - at.getTime();
    if (end <= close) break;
    at = nextActiveTime(close, hours);
  }
  return total / 60_000;
}

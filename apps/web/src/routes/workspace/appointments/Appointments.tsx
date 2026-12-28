import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  IconBuildingStore,
  IconCalendarEvent,
  IconChevronLeft,
  IconChevronRight,
} from '@tabler/icons-react';
import { Button, Chip, EmptyState, IconButton, Menu, cx } from '@showflow/ui';

import { useAppointments, useLocations } from '../../../api/hooks';
import type { CalendarAppointment } from '../../../api/types';
import { can } from '../../../auth/access';
import { useSession } from '../../../auth/guards';
import { Page } from '../../../components/Page';
import { QueryState } from '../../../components/QueryState';
import { formatDate, TIME_ZONE } from '../../../i18n/format';
import { addDays, fromLocal, isoDay, isoTime, localParts, mondayOf } from '../../../lib/zoned';
import { AppointmentDialog } from '../leads/AppointmentDialog';
import styles from './appointments.module.css';

const HOUR_HEIGHT = 48;

/** Start and end in minutes of the start's day; an end after midnight counts as midnight. */
function minutesOf(a: Pick<CalendarAppointment, 'startsAt' | 'endsAt'>, timeZone: string) {
  const [start, end] = [new Date(a.startsAt), new Date(a.endsAt)];
  const minutes = (date: Date) => {
    const p = localParts(date, timeZone);
    return p.hour * 60 + p.minute;
  };
  return {
    start: minutes(start),
    end: isoDay(end, timeZone) === isoDay(start, timeZone) ? minutes(end) : 24 * 60,
  };
}

/** Hours to show: 8 to 20, wider when an appointment lies outside. */
export function visibleHours(
  items: Pick<CalendarAppointment, 'startsAt' | 'endsAt'>[],
  timeZone: string,
): { first: number; last: number } {
  let [first, last] = [8, 20];
  for (const a of items) {
    const { start, end } = minutesOf(a, timeZone);
    first = Math.min(first, Math.floor(start / 60));
    last = Math.max(last, Math.ceil(end / 60));
  }
  return { first, last };
}

/** Side-by-side lanes for appointments that overlap, so none hides another. */
export function lanesOf(
  items: Pick<CalendarAppointment, 'id' | 'startsAt' | 'endsAt'>[],
): Map<string, { lane: number; lanes: number }> {
  const out = new Map<string, { lane: number; lanes: number }>();
  let group: string[] = [];
  let ends: number[] = [];
  let groupEnd = 0;
  const close = () => {
    for (const id of group) out.set(id, { lane: out.get(id)!.lane, lanes: ends.length });
    group = [];
    ends = [];
  };
  for (const a of [...items].sort((x, y) => Date.parse(x.startsAt) - Date.parse(y.startsAt))) {
    const start = Date.parse(a.startsAt);
    const end = Date.parse(a.endsAt);
    if (start >= groupEnd) close();
    const free = ends.findIndex((e) => e <= start);
    const lane = free === -1 ? ends.length : free;
    ends[lane] = end;
    groupEnd = Math.max(groupEnd, end);
    group.push(a.id);
    out.set(a.id, { lane, lanes: 1 });
  }
  close();
  return out;
}

/** Week calendar of one branch, in the branch's time zone. List view on phones. */
export function Appointments() {
  const { t, i18n } = useTranslation();
  const me = useSession();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const locations = useLocations();
  const editable = can(me, ['appointments', 'edit']);
  const canOpenLead = can(me, ['leads', 'view']);
  const [editing, setEditing] = useState<CalendarAppointment | null>(null);

  const list = locations.data ?? [];
  const location = list.find((l) => l.id === params.get('location')) ?? list[0];
  const timeZone = location?.timezone ?? TIME_ZONE;
  const today = isoDay(new Date(), timeZone);
  const week = mondayOf(
    /^\d{4}-\d{2}-\d{2}$/.test(params.get('week') ?? '') ? params.get('week')! : today,
  );
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));

  const range = {
    from: fromLocal(week, '00:00', timeZone).toISOString(),
    to: fromLocal(addDays(week, 7), '00:00', timeZone).toISOString(),
    ...(location ? { locationId: location.id } : {}),
  };
  // Wait for the branch list; an unscoped week would flash every branch.
  const appointments = useAppointments(range, Boolean(location));

  const set = (patch: Record<string, string | null>) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      for (const [key, value] of Object.entries(patch)) {
        if (value === null) next.delete(key);
        else next.set(key, value);
      }
      return next;
    });

  const hours = visibleHours(appointments.data?.appointments ?? [], timeZone);
  const bodyHeight = (hours.last - hours.first) * HOUR_HEIGHT;

  // A week holds few appointments; grouping them on each render is cheap.
  const byDay = (() => {
    const map = new Map<string, CalendarAppointment[]>();
    for (const a of appointments.data?.appointments ?? []) {
      const day = isoDay(new Date(a.startsAt), timeZone);
      map.set(day, [...(map.get(day) ?? []), a]);
    }
    return map;
  })();

  const weekday = new Intl.DateTimeFormat(i18n.language === 'en' ? 'en-GB' : 'de-DE', {
    weekday: 'short',
    timeZone: 'UTC',
  });
  const dayLabel = (day: string) =>
    `${weekday.format(new Date(`${day}T12:00:00Z`))} ${formatDate(`${day}T12:00:00Z`).slice(0, 6)}`;

  const weekLabel = `${formatDate(`${week}T12:00:00Z`)} – ${formatDate(`${addDays(week, 6)}T12:00:00Z`)}`;

  const toolbar = (
    <div className={styles.toolbar}>
      {list.length > 1 && (
        <Menu
          label={t('appointments.location')}
          trigger={(props) => (
            <Chip {...props} icon={<IconBuildingStore size={14} />} active>
              {location?.name}
            </Chip>
          )}
          items={list.map((l) => ({
            id: l.id,
            label: l.name,
            checked: l.id === location?.id,
            onSelect: () => set({ location: l.id }),
          }))}
        />
      )}
      <IconButton
        size="sm"
        icon={<IconChevronLeft size={14} />}
        label={t('appointments.previousWeek')}
        onClick={() => set({ week: addDays(week, -7) })}
      />
      <Button size="sm" disabled={week === mondayOf(today)} onClick={() => set({ week: null })}>
        {t('appointments.thisWeek')}
      </Button>
      <IconButton
        size="sm"
        icon={<IconChevronRight size={14} />}
        label={t('appointments.nextWeek')}
        onClick={() => set({ week: addDays(week, 7) })}
      />
      <span className={styles.range}>{weekLabel}</span>
    </div>
  );

  const openLead = (a: CalendarAppointment) => void navigate(`/leads?lead=${a.leadId}`);

  return (
    <Page
      title={t('nav.appointments')}
      icon={<IconCalendarEvent size={16} stroke={1.75} />}
      toolbar={toolbar}
    >
      <QueryState query={locations}>
        {() =>
          !location ? (
            <EmptyState
              icon={<IconBuildingStore size={18} />}
              title={t('appointments.noLocationTitle')}
              description={t('appointments.noLocationDescription')}
            />
          ) : (
            <QueryState query={appointments}>
              {() => (
                <>
                  {appointments.data?.appointments.length === 0 && (
                    <p className={styles.emptyWeek} role="status">
                      {t('appointments.emptyWeek')}
                    </p>
                  )}
                  <section
                    className={styles.week}
                    aria-label={t('appointments.calendar')}
                    // The previous week stays while the next one loads.
                    data-stale={appointments.isPlaceholderData || undefined}
                    aria-busy={appointments.isPlaceholderData}
                  >
                    <div className={styles.hours} aria-hidden>
                      <div className={styles.dayHead} />
                      {Array.from({ length: hours.last - hours.first }, (_, i) => (
                        <div key={i} className={styles.hour} style={{ height: HOUR_HEIGHT }}>
                          {String(hours.first + i).padStart(2, '0')}:00
                        </div>
                      ))}
                    </div>
                    {days.map((day) => {
                      const lanes = lanesOf(byDay.get(day) ?? []);
                      return (
                        <div key={day} className={styles.day}>
                          <div className={cx(styles.dayHead, day === today && styles.today)}>
                            {dayLabel(day)}
                          </div>
                          <div className={styles.dayBody} style={{ height: bodyHeight }}>
                            {(byDay.get(day) ?? []).map((a) => {
                              const { start, end } = minutesOf(a, timeZone);
                              const top = (start / 60 - hours.first) * HOUR_HEIGHT;
                              const height = Math.max(((end - start) / 60) * HOUR_HEIGHT, 22);
                              const { lane, lanes: count } = lanes.get(a.id)!;
                              const edit = editable && a.status === 'scheduled';
                              return (
                                <button
                                  key={a.id}
                                  type="button"
                                  className={cx(
                                    styles.event,
                                    a.status === 'cancelled' && styles.cancelled,
                                    a.status === 'completed' && styles.completed,
                                    a.status === 'no_show' && styles.noShow,
                                    a.rescheduleRequestedAt && styles.wish,
                                  )}
                                  disabled={!edit && !canOpenLead}
                                  aria-label={`${dayLabel(day)}, ${isoTime(new Date(a.startsAt), timeZone)}–${isoTime(new Date(a.endsAt), timeZone)}, ${a.name || t('common.notSet')}, ${a.rescheduleRequestedAt ? t('appointments.wishShort') : t(`appointmentStatus.${a.status}`)}`}
                                  style={{
                                    // The minimum height must not reach below the day.
                                    top: Math.min(top, bodyHeight - height),
                                    height,
                                    left: `calc(${(lane / count) * 100}% + 2px)`,
                                    width: `calc(${100 / count}% - 4px)`,
                                  }}
                                  onClick={() => (edit ? setEditing(a) : openLead(a))}
                                >
                                  <span className={styles.eventTime}>
                                    {isoTime(new Date(a.startsAt), timeZone)}–
                                    {isoTime(new Date(a.endsAt), timeZone)}
                                  </span>
                                  <span className={styles.eventName}>
                                    {a.name || t('common.notSet')}
                                  </span>
                                  {a.rescheduleRequestedAt && (
                                    <span className={styles.eventWish}>
                                      {t('appointments.wishShort')}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </section>

                  {/* The toolbar has no room for it on phones. */}
                  <p className={styles.agendaRange}>{weekLabel}</p>
                  <ul
                    className={styles.agenda}
                    aria-label={t('appointments.calendar')}
                    data-stale={appointments.isPlaceholderData || undefined}
                  >
                    {days.map((day) => (
                      <li key={day}>
                        <h3 className={cx(styles.agendaDay, day === today && styles.today)}>
                          {dayLabel(day)}
                        </h3>
                        {(byDay.get(day) ?? []).length === 0 ? (
                          <p className={styles.agendaEmpty}>{t('appointments.free')}</p>
                        ) : (
                          (byDay.get(day) ?? []).map((a) => (
                            <button
                              key={a.id}
                              type="button"
                              className={cx(
                                styles.agendaItem,
                                a.status === 'cancelled' && styles.cancelled,
                                a.rescheduleRequestedAt && styles.wish,
                              )}
                              disabled={!canOpenLead}
                              onClick={() => openLead(a)}
                            >
                              <span className={styles.eventTime}>
                                {isoTime(new Date(a.startsAt), timeZone)}–
                                {isoTime(new Date(a.endsAt), timeZone)}
                              </span>
                              <span>{a.name || t('common.notSet')}</span>
                              <span className={styles.agendaStatus}>
                                {a.rescheduleRequestedAt
                                  ? t('appointments.wishShort')
                                  : t(`appointmentStatus.${a.status}`)}
                              </span>
                            </button>
                          ))
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </QueryState>
          )
        }
      </QueryState>

      {editing && (
        <AppointmentDialog
          lead={{
            id: editing.leadId,
            name: editing.name,
            email: editing.email,
            locationId: editing.locationId,
            preferredDate: null,
            timeWindow: null,
            preferredTime: null,
          }}
          appointment={editing}
          locations={list}
          onClose={() => setEditing(null)}
          onOpenLead={canOpenLead ? () => openLead(editing) : undefined}
        />
      )}
    </Page>
  );
}

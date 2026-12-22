import { useMemo, useState } from 'react';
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

const FIRST_HOUR = 8;
const LAST_HOUR = 20;
const HOUR_HEIGHT = 48;

/** Minutes since FIRST_HOUR, clamped to the visible day. */
function minutesInDay(date: Date, timeZone: string): number {
  const p = localParts(date, timeZone);
  const minutes = (p.hour - FIRST_HOUR) * 60 + p.minute;
  return Math.min(Math.max(minutes, 0), (LAST_HOUR - FIRST_HOUR) * 60);
}

/** Week calendar of one branch, in the branch's time zone. List view on phones. */
export function Appointments() {
  const { t, i18n } = useTranslation();
  const me = useSession();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const locations = useLocations();
  const editable = can(me, ['appointments', 'edit']);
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

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarAppointment[]>();
    for (const a of appointments.data?.appointments ?? []) {
      const day = isoDay(new Date(a.startsAt), timeZone);
      map.set(day, [...(map.get(day) ?? []), a]);
    }
    return map;
  }, [appointments.data, timeZone]);

  const weekday = new Intl.DateTimeFormat(i18n.language === 'en' ? 'en-GB' : 'de-DE', {
    weekday: 'short',
    timeZone: 'UTC',
  });
  const dayLabel = (day: string) =>
    `${weekday.format(new Date(`${day}T12:00:00Z`))} ${formatDate(`${day}T12:00:00Z`).slice(0, 6)}`;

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
      <Button size="sm" onClick={() => set({ week: null })}>
        {t('appointments.thisWeek')}
      </Button>
      <IconButton
        size="sm"
        icon={<IconChevronRight size={14} />}
        label={t('appointments.nextWeek')}
        onClick={() => set({ week: addDays(week, 7) })}
      />
      <span className={styles.range}>
        {formatDate(`${week}T12:00:00Z`)} – {formatDate(`${addDays(week, 6)}T12:00:00Z`)}
      </span>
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
                  <section className={styles.week} aria-label={t('appointments.calendar')}>
                    <div className={styles.hours} aria-hidden>
                      <div className={styles.dayHead} />
                      {Array.from({ length: LAST_HOUR - FIRST_HOUR }, (_, i) => (
                        <div key={i} className={styles.hour} style={{ height: HOUR_HEIGHT }}>
                          {String(FIRST_HOUR + i).padStart(2, '0')}:00
                        </div>
                      ))}
                    </div>
                    {days.map((day) => (
                      <div key={day} className={styles.day}>
                        <div className={cx(styles.dayHead, day === today && styles.today)}>
                          {dayLabel(day)}
                        </div>
                        <div
                          className={styles.dayBody}
                          style={{ height: (LAST_HOUR - FIRST_HOUR) * HOUR_HEIGHT }}
                        >
                          {(byDay.get(day) ?? []).map((a) => {
                            const top = minutesInDay(new Date(a.startsAt), timeZone);
                            const bottom = minutesInDay(new Date(a.endsAt), timeZone);
                            return (
                              <button
                                key={a.id}
                                type="button"
                                className={cx(
                                  styles.event,
                                  a.status === 'cancelled' && styles.cancelled,
                                  a.status === 'completed' && styles.completed,
                                )}
                                aria-label={`${dayLabel(day)}, ${isoTime(new Date(a.startsAt), timeZone)}–${isoTime(new Date(a.endsAt), timeZone)}, ${a.name || t('common.notSet')}, ${t(`appointmentStatus.${a.status}`)}`}
                                style={{
                                  top: (top / 60) * HOUR_HEIGHT,
                                  height: Math.max(((bottom - top) / 60) * HOUR_HEIGHT, 22),
                                }}
                                onClick={() =>
                                  editable && a.status === 'scheduled' ? setEditing(a) : openLead(a)
                                }
                              >
                                <span className={styles.eventTime}>
                                  {isoTime(new Date(a.startsAt), timeZone)}–
                                  {isoTime(new Date(a.endsAt), timeZone)}
                                </span>
                                <span className={styles.eventName}>
                                  {a.name || t('common.notSet')}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </section>

                  <ul className={styles.agenda} aria-label={t('appointments.calendar')}>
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
                              )}
                              onClick={() => openLead(a)}
                            >
                              <span className={styles.eventTime}>
                                {isoTime(new Date(a.startsAt), timeZone)}–
                                {isoTime(new Date(a.endsAt), timeZone)}
                              </span>
                              <span>{a.name || t('common.notSet')}</span>
                              <span className={styles.agendaStatus}>
                                {t(`appointmentStatus.${a.status}`)}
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
          }}
          appointment={editing}
          locations={list}
          onClose={() => setEditing(null)}
        />
      )}
    </Page>
  );
}

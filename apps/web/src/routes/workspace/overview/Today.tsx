import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { canSeeFollowUps } from '@showflow/shared';

import { leadsSearch, useAppointments, useFollowUps, useLeads } from '../../../api/hooks';
import type { CalendarAppointment } from '../../../api/types';
import { can } from '../../../auth/access';
import { useSession } from '../../../auth/guards';
import { formatDate, formatDateTime, formatNumber, TIME_ZONE } from '../../../i18n/format';
import { addDays, fromLocal, isoDay, isoTime, mondayOf } from '../../../lib/zoned';
import { Section } from './parts';
import styles from './overview.module.css';

const ROWS = 4;
/** shortcut: wishes for appointments further ahead show up later, widen when that is too late. */
const WISH_DAYS = 30;

interface Item {
  id: string;
  name: string;
  detail: string;
  to: string;
}

/** What waits for somebody today, whatever period and filters the numbers are set to. */
export function Today() {
  const { t } = useTranslation();
  const me = useSession();
  const seesLeads = can(me, ['leads', 'view']);
  const seesAppointments = can(me, ['appointments', 'view']);
  const seesFollowUps = Boolean(me.role && canSeeFollowUps(me.role));

  const now = new Date().toISOString();
  const today = isoDay(new Date(), TIME_ZONE);
  const midnight = (days: number) =>
    fromLocal(addDays(today, days), '00:00', TIME_ZONE).toISOString();
  const open = useLeads(
    leadsSearch({
      ack: 'open',
      duplicates: 'exclude',
      sort: 'createdAt',
      dir: 'asc',
      pageSize: ROWS,
    }),
    seesLeads,
  );
  const appointments = useAppointments(
    { from: midnight(0), to: midnight(WISH_DAYS) },
    seesAppointments,
  );
  const followUps = useFollowUps('', seesFollowUps);

  if (!seesLeads && !seesAppointments && !seesFollowUps) return null;

  const scheduled = (appointments.data?.appointments ?? []).filter((a) => a.status === 'scheduled');
  const wishes = scheduled.filter((a) => a.rescheduleRequestedAt);
  // What is still to come first; past ones wait for "visited" or "did not come".
  const todays = scheduled
    .filter((a) => a.startsAt < midnight(1))
    .sort((a, b) => Number(a.endsAt < now) - Number(b.endsAt < now));
  // The same ones the navigation counts: the user's own and those nobody is responsible for.
  const due = (followUps.data?.followUps ?? []).filter(
    (f) => f.dueOn <= today && (!f.assigneeUserId || f.assigneeUserId === me.user.id),
  );

  const leadPath = (id: string) => `/leads?lead=${id}`;
  const calendarPath = (a: CalendarAppointment) =>
    `/appointments?location=${a.locationId}&week=${mondayOf(isoDay(new Date(a.startsAt), a.timezone))}`;
  const appointmentPath = (a: CalendarAppointment) =>
    seesLeads ? leadPath(a.leadId) : calendarPath(a);

  // `to` only where one page holds the whole group. The calendar shows one branch and week, so
  // appointments are listed in full.
  const groups: Array<{ id: string; to?: string; total: number; items: Item[] }> = [
    {
      id: 'open',
      to: '/leads?ack=open&repeats=hide',
      total: open.data?.total ?? 0,
      items: (open.data?.leads ?? []).map((l) => ({
        id: l.id,
        name: l.name,
        to: leadPath(l.id),
        detail: formatDateTime(l.createdAt),
      })),
    },
    {
      id: 'wishes',
      total: wishes.length,
      items: wishes.map((a) => ({
        id: a.id,
        name: a.name,
        to: appointmentPath(a),
        detail: formatDateTime(a.startsAt, a.timezone),
      })),
    },
    {
      id: 'followUps',
      to: '/followups',
      total: due.length,
      items: due.slice(0, ROWS).map((f) => ({
        id: f.id,
        name: f.name,
        to: leadPath(f.leadId),
        detail: f.dueOn < today ? formatDate(f.dueOn) : (f.dueTime ?? t('overview.today.today')),
      })),
    },
    {
      id: 'appointments',
      total: todays.length,
      items: todays.map((a) => ({
        id: a.id,
        name: a.name,
        to: appointmentPath(a),
        detail: `${isoTime(new Date(a.startsAt), a.timezone)}, ${a.locationName}`,
      })),
    },
  ].filter((group) => group.total > 0);

  const queries = [open, appointments, followUps];
  const failed = queries.some((q) => q.isError && !q.data);
  const loading = queries.some((q) => q.isLoading);

  return (
    <Section title={t('overview.today.title')} hint={t('overview.today.hint')}>
      <div className={styles.today}>
        {groups.map((group) => (
          <div key={group.id} className={styles.todayGroup}>
            <h3>
              {group.to ? (
                <Link to={group.to}>{t(`overview.today.${group.id}`)}</Link>
              ) : (
                t(`overview.today.${group.id}`)
              )}
              <span className={styles.todayCount} data-tone={group.id}>
                {formatNumber(group.total)}
              </span>
            </h3>
            <ul>
              {group.items.map((item) => (
                <li key={item.id}>
                  <Link className={styles.todayRow} to={item.to}>
                    <span className={styles.todayName}>{item.name || t('common.notSet')}</span>
                    <span className={styles.todayDetail}>{item.detail}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {/* A list that could not be read must not pass as "nothing to do". */}
        {failed ? (
          <p className={styles.todayNote} role="status">
            {t('overview.today.failed')}
          </p>
        ) : loading ? (
          <p className={styles.todayNote}>{t('common.loading')}</p>
        ) : (
          groups.length === 0 && <p className={styles.todayNote}>{t('overview.today.done')}</p>
        )}
      </div>
    </Section>
  );
}

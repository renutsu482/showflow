import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { canSeeFollowUps } from '@showflow/shared';

import { leadsSearch, useAppointments, useFollowUps, useLeads } from '../../../api/hooks';
import { can } from '../../../auth/access';
import { useSession } from '../../../auth/guards';
import { formatDate, formatDateTime, formatNumber, TIME_ZONE } from '../../../i18n/format';
import { addDays, fromLocal, isoDay, isoTime } from '../../../lib/zoned';
import { Section } from './parts';
import styles from './overview.module.css';

const ROWS = 4;
/** shortcut: wishes for appointments further ahead show up later, widen when that is too late. */
const WISH_DAYS = 30;

interface Item {
  id: string;
  leadId: string;
  name: string;
  detail: string;
}

/** What waits for somebody today, whatever period and filters the numbers are set to. */
export function Today() {
  const { t } = useTranslation();
  const me = useSession();
  const seesLeads = can(me, ['leads', 'view']);
  const seesAppointments = can(me, ['appointments', 'view']);
  const seesFollowUps = Boolean(me.role && canSeeFollowUps(me.role));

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
  const todays = scheduled.filter((a) => a.startsAt < midnight(1));
  // The same ones the navigation counts: the user's own and those nobody is responsible for.
  const due = (followUps.data?.followUps ?? []).filter(
    (f) => f.dueOn <= today && (!f.assigneeUserId || f.assigneeUserId === me.user.id),
  );

  const groups: Array<{ id: string; to: string; total: number; items: Item[] }> = [
    {
      id: 'open',
      to: '/leads?ack=open&repeats=hide',
      total: open.data?.total ?? 0,
      items: (open.data?.leads ?? []).map((l) => ({
        id: l.id,
        leadId: l.id,
        name: l.name,
        detail: formatDateTime(l.createdAt),
      })),
    },
    {
      id: 'wishes',
      to: '/appointments',
      total: wishes.length,
      items: wishes.map((a) => ({ ...a, detail: formatDateTime(a.startsAt) })),
    },
    {
      id: 'followUps',
      to: '/followups',
      total: due.length,
      items: due.map((f) => ({
        ...f,
        detail: f.dueOn < today ? formatDate(f.dueOn) : (f.dueTime ?? t('overview.today.today')),
      })),
    },
    {
      id: 'appointments',
      to: '/appointments',
      total: todays.length,
      items: todays.map((a) => ({
        ...a,
        detail: `${isoTime(new Date(a.startsAt), TIME_ZONE)}, ${a.locationName}`,
      })),
    },
  ].filter((group) => group.total > 0);

  const queries = [open, appointments, followUps];
  const failed = queries.some((q) => q.isError && !q.data);
  const loading = queries.some((q) => q.isLoading);

  const row = (item: Item): ReactNode => (
    <>
      <span className={styles.todayName}>{item.name || t('common.notSet')}</span>
      <span className={styles.todayDetail}>{item.detail}</span>
    </>
  );

  return (
    <Section title={t('overview.today.title')} hint={t('overview.today.hint')}>
      <div className={styles.today}>
        {groups.map((group) => (
          <div key={group.id} className={styles.todayGroup}>
            <h3>
              <Link to={group.to}>{t(`overview.today.${group.id}`)}</Link>
              <span className={styles.todayCount} data-tone={group.id}>
                {formatNumber(group.total)}
              </span>
            </h3>
            <ul>
              {group.items.slice(0, ROWS).map((item) => (
                <li key={item.id}>
                  {seesLeads ? (
                    <Link className={styles.todayRow} to={`/leads?lead=${item.leadId}`}>
                      {row(item)}
                    </Link>
                  ) : (
                    <span className={styles.todayRow}>{row(item)}</span>
                  )}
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

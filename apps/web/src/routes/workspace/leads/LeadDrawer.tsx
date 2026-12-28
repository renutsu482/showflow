import { useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import {
  IconBellPlus,
  IconCalendarPlus,
  IconCheck,
  IconDots,
  IconDownload,
  IconTrash,
} from '@tabler/icons-react';
import {
  canSeeFollowUps,
  type AppointmentStatus,
  type LeadAnswer,
  type LeadStatus,
} from '@showflow/shared';
import {
  Alert,
  Badge,
  Button,
  Drawer,
  Field,
  IconButton,
  Menu,
  Select,
  Spinner,
  Textarea,
} from '@showflow/ui';

import {
  downloadLeadExport,
  useAcknowledgeLead,
  useAddNote,
  useDeleteLead,
  useLead,
  useUpdateAppointment,
  useUpdateFollowUp,
  useUpdateLead,
} from '../../../api/hooks';
import type {
  LeadAppointment,
  LeadDetail,
  LeadEvent,
  LeadNotification,
  Location,
} from '../../../api/types';
import { can } from '../../../auth/access';
import { useSession } from '../../../auth/guards';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { errorMessage } from '../../../components/errors';
import { formatCurrency, formatDate, formatDateTime, formatNumber } from '../../../i18n/format';
import { isoTime } from '../../../lib/zoned';
import { FollowUpDialog } from '../followups/FollowUpDialog';
import { AppointmentDialog, wishText } from './AppointmentDialog';
import { AckBadge, ChannelLabel, LeadStatusChip, PreferredTime } from './LeadBits';
import { StatusSteps } from './StatusSteps';
import styles from './leads.module.css';

function answerText(t: TFunction, { type, value }: LeadAnswer): string {
  if (value === null) return '•••';
  if (typeof value === 'boolean') return t(value ? 'leads.answerYes' : 'leads.answerNo');
  if (typeof value === 'number') return formatNumber(value);
  if (Array.isArray(value)) return value.join(', ');
  return type === 'date' ? formatDate(value) : value;
}

interface Props {
  id: string;
  onClose: () => void;
  onOpenLead: (id: string) => void;
  locations: Location[];
  editable: boolean;
  isOwner: boolean;
  /** Beside the list instead of over it. */
  docked: boolean;
  noteDrafts: Map<string, string>;
}

type TimelineItem =
  | { key: string; at: string; kind: 'event'; event: LeadEvent }
  | { key: string; at: string; kind: 'notification'; notification: LeadNotification };

function Section({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className={styles.section}>
      <header className={styles.sectionHeader}>
        <h3>{title}</h3>
        {action}
      </header>
      {children}
    </section>
  );
}

function eventText(
  t: TFunction,
  event: LeadEvent,
  locations: Location[],
  appointments: LeadAppointment[],
): string {
  const d = event.data;
  const locationName = (id: unknown) =>
    locations.find((l) => l.id === id)?.name ?? t('common.notSet');
  switch (event.type) {
    case 'created':
      return d.source === 'staff'
        ? t('timeline.createdStaff', { who: event.actorName ?? t('common.notSet') })
        : t('timeline.created');
    case 'status_changed':
      return t(d.automatic ? 'timeline.statusAuto' : 'timeline.status', {
        from: t(`leadStatus.${String(d.from)}`),
        to: t(`leadStatus.${String(d.to)}`),
      });
    case 'sale_import':
      return t('timeline.saleImport', {
        from: t(`leadStatus.${String(d.from)}`),
        to: t(`leadStatus.${String(d.to)}`),
      });
    case 'location_changed':
      return t('timeline.location', { from: locationName(d.from), to: locationName(d.to) });
    case 'acknowledged':
      return d.via === 'app' ? t('timeline.acknowledgedApp') : t('timeline.acknowledged');
    case 'appointment_scheduled':
    case 'appointment_updated':
    case 'appointment_completed':
    case 'appointment_no_show':
    case 'appointment_cancelled':
      return t(d.byCustomer ? 'timeline.customer_cancelled' : `timeline.${event.type}`, {
        time:
          typeof d.startsAt === 'string'
            ? formatDateTime(
                d.startsAt,
                appointments.find((a) => a.id === d.appointmentId)?.timezone,
              )
            : '',
      });
    case 'appointment_reschedule_requested':
      return t('timeline.customer_reschedule', {
        time: [
          typeof d.day === 'string' && formatDate(d.day),
          typeof d.timeWindow === 'string' && t(`timeWindow.${d.timeWindow}`),
        ]
          .filter(Boolean)
          .join(', '),
      });
    case 'follow_up_created':
    case 'follow_up_updated':
    case 'follow_up_done':
      return t(`timeline.${event.type}`, {
        day: typeof d.dueOn === 'string' ? formatDate(d.dueOn) : '',
      });
    default:
      return t(`timeline.${event.type}`, { defaultValue: event.type });
  }
}

function notificationText(t: TFunction, n: LeadNotification): string {
  const who =
    n.recipient === 'customer' ? t('timeline.customer') : (n.recipientName ?? t('common.notSet'));
  return t('timeline.message', {
    kind: t(`notificationKind.${n.kind}`),
    channel: t(`channel.${n.channel}`),
    who,
  });
}

const notificationTone = (status: LeadNotification['status']) =>
  status === 'sent' ? 'accent' : status === 'failed' ? 'danger' : 'neutral';

export function LeadDrawer({
  id,
  onClose,
  onOpenLead,
  locations,
  editable,
  isOwner,
  docked,
  noteDrafts,
}: Props) {
  const { t } = useTranslation();
  const query = useLead(id);
  const detail = query.data;

  return (
    <Drawer
      open
      docked={docked}
      onClose={onClose}
      closeLabel={t('common.close')}
      title={detail ? detail.lead.name || t('common.notSet') : t('leads.drawerTitle')}
      titleAddon={detail && <LeadStatusChip status={detail.lead.status} />}
    >
      {query.isPending ? (
        <div className={styles.drawerLoading}>
          <Spinner size={18} label={t('common.loading')} />
        </div>
      ) : query.isError || !detail ? (
        <Alert tone="error">{errorMessage(t, query.error)}</Alert>
      ) : (
        <LeadBody
          detail={detail}
          locations={locations}
          editable={editable}
          isOwner={isOwner}
          noteDrafts={noteDrafts}
          onOpenLead={onOpenLead}
          onDeleted={onClose}
        />
      )}
    </Drawer>
  );
}

function LeadBody({
  detail,
  locations,
  editable,
  isOwner,
  noteDrafts,
  onOpenLead,
  onDeleted,
}: {
  detail: LeadDetail;
  locations: Location[];
  editable: boolean;
  isOwner: boolean;
  noteDrafts: Map<string, string>;
  onOpenLead: (id: string) => void;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const { lead } = detail;
  const update = useUpdateLead(lead.id);
  const acknowledge = useAcknowledgeLead(lead.id);
  const addNote = useAddNote(lead.id);
  const remove = useDeleteLead();
  const updateAppointment = useUpdateAppointment();
  const [note, setNoteText] = useState(noteDrafts.get(lead.id) ?? '');
  const setNote = (text: string) => {
    noteDrafts.set(lead.id, text);
    setNoteText(text);
  };
  const [cancelReason, setCancelReason] = useState<string | null>(null);
  const [booking, setBooking] = useState<LeadAppointment | 'new' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [cancelling, setCancelling] = useState<LeadAppointment | null>(null);
  const [exportError, setExportError] = useState<unknown>(null);

  const timeline = useMemo<TimelineItem[]>(
    () =>
      [
        ...detail.events
          // Sent messages are listed with their delivery state below.
          .filter((e) => e.type !== 'notification_sent' && e.type !== 'notification_failed')
          .map((event) => ({
            key: `e${event.id}`,
            at: event.createdAt,
            kind: 'event' as const,
            event,
          })),
        ...detail.notifications.map((notification) => ({
          key: `n${notification.id}`,
          at: notification.sentAt ?? notification.createdAt,
          kind: 'notification' as const,
          notification,
        })),
      ].sort((a, b) => b.at.localeCompare(a.at)),
    [detail],
  );

  const controlsRef = useRef<HTMLDivElement>(null);
  // The form goes away with the focus in it: on to the button that is next to its place.
  const closeCancelForm = () => {
    flushSync(() => setCancelReason(null));
    Array.from(controlsRef.current?.querySelectorAll('button') ?? [])
      .at(-1)
      ?.focus();
  };

  const setStatus = (next: LeadStatus) => {
    if (update.isPending) return;
    setCancelReason(null);
    update.mutate({ status: next });
  };

  const setAppointmentStatus = (appointment: LeadAppointment, status: AppointmentStatus) =>
    updateAppointment.mutate({ id: appointment.id, status, notifyCustomer: true });

  // The step fills on the click, not when the answer arrives.
  const status = (update.isPending && update.variables.status) || lead.status;

  const mutationError = update.error ?? acknowledge.error ?? updateAppointment.error;

  return (
    <div className={styles.drawerBody}>
      {mutationError && <Alert tone="error">{errorMessage(t, mutationError)}</Alert>}

      {!lead.acknowledgedAt ? (
        <Alert
          tone="warning"
          title={lead.escalatedAt ? t('leads.ack.escalatedTitle') : t('leads.ack.openTitle')}
        >
          {t('leads.ack.explain')}
          {editable && (
            <div className={styles.alertAction}>
              <Button
                size="sm"
                variant="primary"
                loading={acknowledge.isPending}
                onClick={() => acknowledge.mutate(undefined)}
              >
                {t('leads.ack.action')}
              </Button>
            </div>
          )}
        </Alert>
      ) : (
        <p className={styles.muted}>
          {t('leads.ack.by', {
            name: lead.acknowledgedBy ?? t('common.notSet'),
            time: formatDateTime(lead.acknowledgedAt),
          })}
        </p>
      )}

      <div ref={controlsRef} className={styles.controls}>
        <StatusSteps
          status={status}
          editable={editable}
          pending={update.isPending}
          onChange={setStatus}
        />
        {editable && status !== 'cancelled' && cancelReason === null && (
          <button type="button" className={styles.link} onClick={() => setCancelReason('')}>
            {t('leads.cancelLead')}
          </button>
        )}
        <Field label={t('leads.columns.location')}>
          <Select
            value={lead.locationId ?? ''}
            disabled={!editable || update.isPending}
            placeholder={t('common.notSet')}
            options={locations.map((l) => ({ value: l.id, label: l.name }))}
            onChange={(e) => e.target.value && update.mutate({ locationId: e.target.value })}
          />
        </Field>
      </div>
      {editable && !lead.acknowledgedAt && <p className={styles.hint}>{t('leads.locationHint')}</p>}

      {cancelReason !== null && (
        <div className={styles.inlineForm}>
          <Field label={t('leads.cancelReason')} hint={t('common.optional')}>
            <Textarea
              autoFocus
              rows={2}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
            />
          </Field>
          <div className={styles.inlineButtons}>
            <Button size="sm" onClick={closeCancelForm}>
              {t('common.cancel')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              loading={update.isPending}
              onClick={() =>
                update.mutate(
                  { status: 'cancelled', reason: cancelReason.trim() || undefined },
                  { onSuccess: closeCancelForm },
                )
              }
            >
              {t('leads.cancelLead')}
            </Button>
          </div>
        </div>
      )}

      <Section title={t('leads.sections.contact')}>
        <dl className={styles.facts}>
          <dt>{t('leads.fields.email')}</dt>
          <dd>
            {!lead.email ? (
              t('common.notSet')
            ) : lead.email.includes('•') ? (
              lead.email
            ) : (
              <a href={`mailto:${lead.email}`}>{lead.email}</a>
            )}
          </dd>
          <dt>{t('leads.fields.phone')}</dt>
          <dd>
            {!lead.phone ? (
              t('common.notSet')
            ) : lead.phone.includes('•') ? (
              lead.phone
            ) : (
              <a href={`tel:${lead.phone}`}>{lead.phone}</a>
            )}
          </dd>
          <dt>{t('leads.fields.language')}</dt>
          <dd>{t(`languages.${lead.locale}`)}</dd>
          <dt>{t('leads.columns.preferred')}</dt>
          <dd>
            <PreferredTime lead={lead} />
          </dd>
          <dt>{lead.interestLabel ?? t('leads.fields.interest')}</dt>
          <dd>{lead.interest ?? t('common.notSet')}</dd>
          <dt>{t('leads.columns.received')}</dt>
          <dd>{formatDateTime(lead.createdAt)}</dd>
          <dt>{t('leads.columns.ack')}</dt>
          <dd>
            <AckBadge lead={lead} />
          </dd>
        </dl>
        {lead.duplicateOf && (
          <p className={styles.hint}>
            {t('leads.repeatOf', { time: formatDateTime(lead.duplicateOf.createdAt) })}{' '}
            <button
              type="button"
              className={styles.link}
              onClick={() => onOpenLead(lead.duplicateOf!.id)}
            >
              {t('leads.openFirst')}
            </button>
          </p>
        )}
        {lead.repeatCount > 0 && (
          <p className={styles.hint}>{t('leads.repeats', { count: lead.repeatCount })}</p>
        )}
      </Section>

      {lead.answers.length > 0 && (
        <Section title={t('leads.sections.answers')}>
          <dl className={styles.answers}>
            {lead.answers.map((answer) => (
              <div key={answer.fieldId}>
                <dt>{answer.label}</dt>
                <dd>{answerText(t, answer)}</dd>
              </div>
            ))}
          </dl>
        </Section>
      )}

      <Section
        title={t('leads.sections.appointments')}
        action={
          editable && (
            <Button
              size="sm"
              icon={<IconCalendarPlus size={14} />}
              onClick={() => setBooking('new')}
            >
              {t('appointments.book')}
            </Button>
          )
        }
      >
        {detail.appointments.length === 0 ? (
          <p className={styles.muted}>{t('appointments.none')}</p>
        ) : (
          <ul className={styles.list}>
            {detail.appointments.map((a) => (
              <li key={a.id} className={styles.listItem}>
                <div>
                  <div>
                    {formatDateTime(a.startsAt, a.timezone)}–
                    {isoTime(new Date(a.endsAt), a.timezone)}
                  </div>
                  <div className={styles.muted}>
                    {a.locationName}
                    {a.note ? ` · ${a.note}` : ''}
                  </div>
                  {a.rescheduleRequestedAt && (
                    <div>
                      {t('appointments.wish', { time: wishText(t, a) })}
                      {a.rescheduleMessage ? ` „${a.rescheduleMessage}“` : ''}
                    </div>
                  )}
                </div>
                <span className={styles.listEnd}>
                  <Badge
                    tone={
                      a.status === 'cancelled'
                        ? 'danger'
                        : a.status === 'completed'
                          ? 'accent'
                          : 'neutral'
                    }
                  >
                    {t(`appointmentStatus.${a.status}`)}
                  </Badge>
                  {editable && a.status === 'scheduled' && (
                    <Menu
                      label={t('appointments.actions')}
                      align="end"
                      trigger={(props) => (
                        <IconButton
                          {...props}
                          size="sm"
                          icon={<IconDots size={14} />}
                          label={t('appointments.actions')}
                        />
                      )}
                      items={[
                        {
                          id: 'edit',
                          label: t('appointments.edit'),
                          onSelect: () => setBooking(a),
                        },
                        ...(a.rescheduleRequestedAt
                          ? [
                              {
                                id: 'wish',
                                label: t('appointments.wishDone'),
                                onSelect: () =>
                                  updateAppointment.mutate({ id: a.id, rescheduleHandled: true }),
                              },
                            ]
                          : []),
                        {
                          id: 'completed',
                          label: t('appointments.markCompleted'),
                          onSelect: () => setAppointmentStatus(a, 'completed'),
                        },
                        {
                          id: 'no_show',
                          label: t('appointments.markNoShow'),
                          onSelect: () => setAppointmentStatus(a, 'no_show'),
                        },
                        {
                          id: 'cancel',
                          label: t('appointments.cancel'),
                          danger: true,
                          // Cancelling writes to the customer, so it asks first.
                          onSelect: () => setCancelling(a),
                        },
                      ]}
                    />
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <FollowUpSection detail={detail} />

      {detail.sales.length > 0 && (
        <Section title={t('leads.sections.sales')}>
          <ul className={styles.list}>
            {detail.sales.map((sale) => (
              <li key={sale.id} className={styles.listItem}>
                <div>
                  <div>
                    {t('leads.saleAmount', { amount: formatCurrency(sale.amountCents / 100) })}
                  </div>
                  <div className={styles.muted}>
                    {/* A day without a time; noon keeps the date in every zone. */}
                    {formatDate(`${sale.soldOn}T12:00:00Z`)}
                    {sale.orderNo ? ` · ${sale.orderNo}` : ''}
                  </div>
                </div>
                {sale.cancelled && <Badge tone="danger">{t('sales.cancelled')}</Badge>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title={t('leads.sections.source')}>
        <dl className={styles.facts}>
          <dt>{t('leads.columns.channel')}</dt>
          <dd>
            <ChannelLabel channel={lead.channel} type={lead.channelType} />
          </dd>
          {(
            [
              ['utm_source', lead.utmSource],
              ['utm_medium', lead.utmMedium],
              ['utm_campaign', lead.utmCampaign],
              ['utm_content', lead.utmContent],
              ['utm_term', lead.utmTerm],
              ['gclid', lead.gclid],
              ['fbclid', lead.fbclid],
            ] as const
          )
            .filter(([, value]) => value)
            .map(([key, value]) => (
              <FactRow key={key} label={key} value={value!} mono />
            ))}
          {lead.referrer && <FactRow label={t('leads.fields.referrer')} value={lead.referrer} />}
          {lead.landingPage && (
            <FactRow label={t('leads.fields.landingPage')} value={lead.landingPage} />
          )}
        </dl>
      </Section>

      <Section title={t('leads.sections.consents')}>
        {detail.consents.length === 0 && <p className={styles.muted}>{t('leads.noConsent')}</p>}
        <ul className={styles.list}>
          {detail.consents.map((c) => (
            <li key={c.kind} className={styles.consent}>
              <div className={styles.listItem}>
                <span>{t(`consentKind.${c.kind}`)}</span>
                <Badge tone={c.granted ? 'accent' : 'neutral'}>
                  {c.granted ? t('leads.consentGiven') : t('leads.consentNotGiven')}
                </Badge>
              </div>
              <details>
                <summary className={styles.muted}>
                  {t('leads.consentDetails', { time: formatDateTime(c.createdAt) })}
                </summary>
                <p className={styles.consentText}>{c.text}</p>
              </details>
            </li>
          ))}
        </ul>
      </Section>

      <Section title={t('leads.sections.timeline')}>
        {editable && (
          <form
            className={styles.inlineForm}
            onSubmit={(e) => {
              e.preventDefault();
              const text = note.trim();
              if (!text) return;
              // Not the callback of mutate(): it is skipped once another request is open. A failure
              // is shown at the field.
              addNote.mutateAsync(text).then(
                () => noteDrafts.get(lead.id)?.trim() === text && setNote(''),
                () => undefined,
              );
            }}
          >
            <Field
              label={t('leads.note')}
              error={addNote.isError ? errorMessage(t, addNote.error) : undefined}
            >
              <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
            <div className={styles.inlineButtons}>
              <Button type="submit" size="sm" disabled={!note.trim()} loading={addNote.isPending}>
                {t('leads.addNote')}
              </Button>
            </div>
          </form>
        )}
        <ol className={styles.timeline}>
          {timeline.map((item) => (
            <li key={item.key} className={styles.timelineItem}>
              <span className={styles.timelineTime}>{formatDateTime(item.at)}</span>
              {item.kind === 'event' ? (
                <div>
                  {item.event.type === 'note' ? (
                    <p className={styles.note}>
                      {typeof item.event.data.text === 'string'
                        ? item.event.data.text
                        : t('timeline.noteHidden')}
                    </p>
                  ) : (
                    <span>{eventText(t, item.event, locations, detail.appointments)}</span>
                  )}
                  {typeof item.event.data.reason === 'string' && (
                    <p className={styles.muted}>{item.event.data.reason}</p>
                  )}
                  {/* "Entered by" already names the person. */}
                  {item.event.actorName && item.event.data.source !== 'staff' && (
                    <span className={styles.muted}> · {item.event.actorName}</span>
                  )}
                </div>
              ) : (
                <div className={styles.listItem}>
                  <span>{notificationText(t, item.notification)}</span>
                  <Badge tone={notificationTone(item.notification.status)}>
                    {t(`notificationStatus.${item.notification.status}`)}
                  </Badge>
                </div>
              )}
            </li>
          ))}
        </ol>
      </Section>

      {isOwner && (
        <Section title={t('leads.sections.privacy')}>
          <p className={styles.muted}>{t('leads.privacyHint')}</p>
          {exportError !== null && <Alert tone="error">{errorMessage(t, exportError)}</Alert>}
          <div className={styles.inlineButtons}>
            <Button
              size="sm"
              icon={<IconDownload size={14} />}
              onClick={() => {
                setExportError(null);
                downloadLeadExport(lead.id).catch(setExportError);
              }}
            >
              {t('leads.export')}
            </Button>
            <Button
              size="sm"
              variant="danger"
              icon={<IconTrash size={14} />}
              onClick={() => setConfirmDelete(true)}
            >
              {t('leads.delete')}
            </Button>
          </div>
        </Section>
      )}

      {booking && (
        <AppointmentDialog
          lead={lead}
          appointment={booking === 'new' ? undefined : booking}
          locations={locations}
          onClose={() => setBooking(null)}
        />
      )}

      <ConfirmDialog
        open={cancelling !== null}
        title={t('appointments.cancelTitle')}
        description={t(
          lead.email ? 'appointments.cancelDescription' : 'appointments.cancelDescriptionNoMail',
          { time: cancelling ? formatDateTime(cancelling.startsAt, cancelling.timezone) : '' },
        )}
        confirmLabel={t('appointments.cancel')}
        pending={updateAppointment.isPending}
        error={updateAppointment.isError ? errorMessage(t, updateAppointment.error) : null}
        onCancel={() => setCancelling(null)}
        onConfirm={() =>
          cancelling &&
          updateAppointment.mutate(
            { id: cancelling.id, status: 'cancelled', notifyCustomer: true },
            { onSuccess: () => setCancelling(null) },
          )
        }
      />

      <ConfirmDialog
        open={confirmDelete}
        title={t('leads.deleteTitle')}
        description={t('leads.deleteDescription')}
        confirmLabel={t('leads.deleteConfirm')}
        pending={remove.isPending}
        error={remove.isError ? errorMessage(t, remove.error) : null}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() =>
          remove.mutate(lead.id, {
            onSuccess: () => {
              setConfirmDelete(false);
              onDeleted();
            },
          })
        }
      />
    </div>
  );
}

/** The open follow-up with its actions, then the finished ones. */
function FollowUpSection({ detail }: { detail: LeadDetail }) {
  const { t } = useTranslation();
  const me = useSession();
  const { lead, followUps } = detail;
  const update = useUpdateFollowUp(lead.id);
  const [dialog, setDialog] = useState<'new' | 'edit' | null>(null);
  if (!me.role || !canSeeFollowUps(me.role)) return null;
  const editable = can(me, ['followups', 'edit']);
  const open = followUps.find((f) => f.status === 'open');

  return (
    <Section
      title={t('leads.sections.followUps')}
      action={
        editable &&
        !open && (
          <Button size="sm" icon={<IconBellPlus size={14} />} onClick={() => setDialog('new')}>
            {t('followUps.plan')}
          </Button>
        )
      }
    >
      {update.isError && (
        <Alert tone="error">
          {errorMessage(t, update.error, { follow_up_closed: t('followUps.closed') })}
        </Alert>
      )}
      {!open && lead.status === 'visited' ? (
        <p className={styles.hint}>{t('followUps.suggest')}</p>
      ) : (
        followUps.length === 0 && <p className={styles.muted}>{t('followUps.none')}</p>
      )}
      {followUps.length > 0 && (
        <ul className={styles.list}>
          {followUps.map((f) => (
            <li key={f.id} className={styles.listItem}>
              <div>
                <div>
                  {formatDate(f.dueOn)}
                  {f.dueTime ? `, ${f.dueTime}` : ''}
                </div>
                <div className={styles.muted}>
                  {f.assigneeName ?? t('followUps.nobody')}
                  {f.note ? ` · ${f.note}` : ''}
                </div>
              </div>
              <span className={styles.listEnd}>
                {f.status !== 'open' ? (
                  <Badge tone={f.status === 'done' ? 'accent' : 'neutral'}>
                    {t(`followUps.status.${f.status}`)}
                  </Badge>
                ) : (
                  editable && (
                    <>
                      <Button size="sm" onClick={() => setDialog('edit')}>
                        {t('followUps.edit')}
                      </Button>
                      <Button
                        size="sm"
                        icon={<IconCheck size={14} />}
                        loading={update.isPending}
                        onClick={() => update.mutate({ id: f.id, status: 'done' })}
                      >
                        {t('followUps.done')}
                      </Button>
                    </>
                  )
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {dialog && (
        <FollowUpDialog
          lead={lead}
          followUp={dialog === 'edit' ? open : undefined}
          onClose={() => setDialog(null)}
        />
      )}
    </Section>
  );
}

function FactRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <>
      <dt>{label}</dt>
      <dd className={mono ? styles.mono : undefined}>{value}</dd>
    </>
  );
}

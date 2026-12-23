/**
 * Texts of lead notifications: staff email and SMS (new request, escalation) and the
 * customer confirmation. SMS never contain customer data, only the branch and the link.
 */
import { TIME_WINDOW_HOURS, type Locale, type TimeWindow } from '@showflow/shared';

import type { MailMessage } from '../mail/mailer.js';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Dates are always German formatted (CLAUDE.md), in the branch's time zone. */
export function formatDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return `${d}.${m}.${y}`;
}

export function formatDateTime(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('de-DE', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}

const WINDOW_LABELS: Record<Locale, Record<TimeWindow, string>> = {
  de: { morning: 'Vormittag', midday: 'Mittag', afternoon: 'Nachmittag', evening: 'Abend' },
  en: { morning: 'Morning', midday: 'Midday', afternoon: 'Afternoon', evening: 'Evening' },
};

export function timeWindowLabel(window: TimeWindow, locale: Locale): string {
  const [from, to] = TIME_WINDOW_HOURS[window];
  const range = `${String(from).padStart(2, '0')}:00–${String(to).padStart(2, '0')}:00`;
  return `${WINDOW_LABELS[locale][window]} (${range}${locale === 'de' ? ' Uhr' : ''})`;
}

function preferredTime(
  lead: { preferredDate: string | null; timeWindow: TimeWindow | null },
  locale: Locale,
) {
  // A time of day without a day is still worth telling the branch.
  if (!lead.preferredDate) {
    return lead.timeWindow ? timeWindowLabel(lead.timeWindow, locale) : null;
  }
  return lead.timeWindow
    ? `${formatDate(lead.preferredDate)}, ${timeWindowLabel(lead.timeWindow, locale)}`
    : formatDate(lead.preferredDate);
}

interface Section {
  paragraphs: string[];
  details?: Array<[string, string]>;
  action?: { label: string; url: string };
  footer: string;
}

function renderMail(to: string, subject: string, body: Section): MailMessage {
  const details = body.details ?? [];
  const text = [
    ...body.paragraphs,
    ...(details.length > 0 ? [details.map(([k, v]) => `${k}: ${v}`).join('\n')] : []),
    ...(body.action ? [`${body.action.label}: ${body.action.url}`] : []),
    '',
    body.footer,
  ].join('\n\n');
  const html = [
    ...body.paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`),
    ...(details.length > 0
      ? [
          `<table cellpadding="4" cellspacing="0" style="border-collapse:collapse">${details
            .map(
              ([k, v]) =>
                `<tr><td style="color:#666666;padding-right:16px">${escapeHtml(k)}</td><td>${escapeHtml(v)}</td></tr>`,
            )
            .join('')}</table>`,
        ]
      : []),
    ...(body.action
      ? [
          `<p><a href="${escapeHtml(body.action.url)}" style="display:inline-block;padding:8px 16px;background:#1E5A47;color:#FFFFFF;border-radius:4px;text-decoration:none">${escapeHtml(body.action.label)}</a></p>`,
        ]
      : []),
    `<p style="color:#666666">${escapeHtml(body.footer)}</p>`,
  ].join('\n');
  return { to, subject, text, html };
}

export interface LeadInfo {
  name: string;
  email: string;
  phone: string;
  preferredDate: string | null;
  timeWindow: TimeWindow | null;
  interest: string | null;
  /** The form's own label for the interest; null for the standard one. */
  interestLabel: string | null;
  channel: string;
  createdAt: Date;
  /** Time of the earlier request when this one is a duplicate. */
  duplicateOf: Date | null;
}

export interface BranchInfo {
  tenantName: string;
  locationName: string | null;
  address: string | null;
  timeZone: string;
}

const branchName = (b: BranchInfo, locale: Locale) =>
  b.locationName ?? (locale === 'de' ? 'ohne Filiale' : 'no branch');

const interestRow = (lead: LeadInfo, standardLabel: string): Array<[string, string]> =>
  lead.interest ? [[lead.interestLabel ?? standardLabel, lead.interest]] : [];

export type StaffKind = 'new_lead' | 'escalation';

export function staffEmail(params: {
  to: string;
  locale: Locale;
  kind: StaffKind;
  lead: LeadInfo;
  branch: BranchInfo;
  ackUrl: string;
  escalationMinutes: number;
}): MailMessage {
  const { lead, branch, locale } = params;
  const where = branchName(branch, locale);
  const received = formatDateTime(lead.createdAt, branch.timeZone);
  const time = preferredTime(lead, locale);
  if (locale === 'de') {
    const subject =
      params.kind === 'escalation'
        ? `Unbestätigt: Anfrage für ${where} von ${lead.name}`
        : `Neue Anfrage für ${where}: ${lead.name}`;
    const intro =
      params.kind === 'escalation'
        ? `Diese Anfrage für ${where} wurde nach ${params.escalationMinutes} Minuten noch nicht bestätigt. Bitte kümmern Sie sich darum oder sprechen Sie die Filiale an.`
        : `Für ${where} ist eine neue Terminanfrage eingegangen. Bitte bestätigen Sie, dass Sie sich darum kümmern.`;
    return renderMail(params.to, subject, {
      paragraphs: [
        intro,
        ...(lead.duplicateOf
          ? [
              `Wiederholte Anfrage: dieselbe Person hat am ${formatDateTime(lead.duplicateOf, branch.timeZone)} schon angefragt.`,
            ]
          : []),
      ],
      details: [
        ['Name', lead.name],
        ['Telefon', lead.phone],
        ['E-Mail', lead.email],
        ...(time ? ([['Wunschtermin', time]] as Array<[string, string]>) : []),
        ...interestRow(lead, 'Interesse'),
        ['Filiale', where],
        ['Eingegangen', received],
        ['Kanal', lead.channel],
      ],
      action: { label: 'Anfrage bestätigen', url: params.ackUrl },
      footer: `Sie erhalten diese Nachricht als Ansprechpartner von ${branch.tenantName}.`,
    });
  }
  const subject =
    params.kind === 'escalation'
      ? `Not acknowledged: request for ${where} from ${lead.name}`
      : `New request for ${where}: ${lead.name}`;
  const intro =
    params.kind === 'escalation'
      ? `This request for ${where} has not been acknowledged after ${params.escalationMinutes} minutes. Please take care of it or contact the branch.`
      : `A new appointment request for ${where} has arrived. Please confirm that you are taking care of it.`;
  return renderMail(params.to, subject, {
    paragraphs: [
      intro,
      ...(lead.duplicateOf
        ? [
            `Repeat request: the same person already asked on ${formatDateTime(lead.duplicateOf, branch.timeZone)}.`,
          ]
        : []),
    ],
    details: [
      ['Name', lead.name],
      ['Phone', lead.phone],
      ['Email', lead.email],
      ...(time ? ([['Preferred time', time]] as Array<[string, string]>) : []),
      ...interestRow(lead, 'Interested in'),
      ['Branch', where],
      ['Received', received],
      ['Channel', lead.channel],
    ],
    action: { label: 'Acknowledge request', url: params.ackUrl },
    footer: `You receive this message as a contact person of ${branch.tenantName}.`,
  });
}

/** No customer data: the text goes through the SMS provider to a staff phone. */
export function staffSms(params: {
  locale: Locale;
  kind: StaffKind;
  branch: BranchInfo;
  ackUrl: string;
  escalationMinutes: number;
}): string {
  const where = `${params.branch.tenantName} ${branchName(params.branch, params.locale)}`;
  if (params.locale === 'de') {
    return params.kind === 'escalation'
      ? `Anfrage für ${where} seit ${params.escalationMinutes} Min. unbestätigt. Bitte bestätigen: ${params.ackUrl}`
      : `Neue Anfrage für ${where}. Bitte bestätigen: ${params.ackUrl}`;
  }
  return params.kind === 'escalation'
    ? `Request for ${where} not acknowledged for ${params.escalationMinutes} min. Please acknowledge: ${params.ackUrl}`
    : `New request for ${where}. Please acknowledge: ${params.ackUrl}`;
}

export function customerEmail(params: {
  locale: Locale;
  lead: LeadInfo;
  branch: BranchInfo;
  ics: string | null;
}): MailMessage {
  const { lead, branch, locale } = params;
  const time = preferredTime(lead, locale);
  const where = branch.locationName ?? branch.tenantName;
  const attachments = params.ics
    ? [{ filename: 'termin.ics', content: params.ics, contentType: 'text/calendar; charset=utf-8' }]
    : undefined;
  const message =
    locale === 'de'
      ? renderMail(lead.email, `Ihre Terminanfrage bei ${branch.tenantName}`, {
          paragraphs: [
            `Guten Tag ${lead.name},`,
            `vielen Dank für Ihre Terminanfrage. Die Filiale ${where} meldet sich bei Ihnen, um den Termin zu bestätigen.`,
            ...(params.ics
              ? ['Im Anhang finden Sie einen vorläufigen Kalendereintrag für Ihren Wunschtermin.']
              : []),
          ],
          details: [
            ['Filiale', branch.address ? `${where}, ${branch.address}` : where],
            ...(time ? ([['Wunschtermin', time]] as Array<[string, string]>) : []),
            ...interestRow(lead, 'Interesse'),
          ],
          footer: `Diese E-Mail wurde automatisch versendet, weil Sie auf der Website von ${branch.tenantName} einen Termin angefragt haben.`,
        })
      : renderMail(lead.email, `Your appointment request at ${branch.tenantName}`, {
          paragraphs: [
            `Hello ${lead.name},`,
            `thank you for your appointment request. The ${where} branch will contact you to confirm the appointment.`,
            ...(params.ics
              ? ['A provisional calendar entry for your preferred time is attached.']
              : []),
          ],
          details: [
            ['Branch', branch.address ? `${where}, ${branch.address}` : where],
            ...(time ? ([['Preferred time', time]] as Array<[string, string]>) : []),
            ...interestRow(lead, 'Interested in'),
          ],
          footer: `This email was sent automatically because you requested an appointment on the website of ${branch.tenantName}.`,
        });
  return attachments ? { ...message, attachments } : message;
}

export type AppointmentMessageKind =
  'appointment_scheduled' | 'appointment_updated' | 'appointment_cancelled';

const timeFormat = (timeZone: string) =>
  new Intl.DateTimeFormat('de-DE', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false });

/** "21.12.2026, 14:00–15:00 Uhr" in the branch's time zone. */
export function appointmentTime(start: Date, end: Date, timeZone: string, locale: Locale): string {
  const day = new Intl.DateTimeFormat('de-DE', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(start);
  const range = `${timeFormat(timeZone).format(start)}–${timeFormat(timeZone).format(end)}`;
  return locale === 'de' ? `${day}, ${range} Uhr` : `${day}, ${range}`;
}

/** Appointment booked, moved or cancelled by the branch. */
export function appointmentEmail(params: {
  kind: AppointmentMessageKind;
  locale: Locale;
  to: string;
  name: string;
  start: Date;
  end: Date;
  branch: BranchInfo;
  ics: string;
}): MailMessage {
  const { kind, locale, branch } = params;
  const where = branch.locationName ?? branch.tenantName;
  const time = appointmentTime(params.start, params.end, branch.timeZone, locale);
  const place = branch.address ? `${where}, ${branch.address}` : where;
  const de = {
    appointment_scheduled: {
      subject: `Ihr Termin bei ${branch.tenantName} am ${time}`,
      lead: 'wir bestätigen Ihren Beratungstermin. Wir freuen uns auf Ihren Besuch.',
    },
    appointment_updated: {
      subject: `Ihr Termin bei ${branch.tenantName} wurde geändert`,
      lead: 'Ihr Beratungstermin wurde geändert. Hier sind die neuen Angaben.',
    },
    appointment_cancelled: {
      subject: `Ihr Termin bei ${branch.tenantName} wurde abgesagt`,
      lead: 'Ihr Beratungstermin wurde abgesagt. Bei Fragen melden Sie sich gern bei der Filiale.',
    },
  }[kind];
  const en = {
    appointment_scheduled: {
      subject: `Your appointment at ${branch.tenantName} on ${time}`,
      lead: 'we confirm your consultation appointment and look forward to your visit.',
    },
    appointment_updated: {
      subject: `Your appointment at ${branch.tenantName} has changed`,
      lead: 'your consultation appointment has changed. These are the new details.',
    },
    appointment_cancelled: {
      subject: `Your appointment at ${branch.tenantName} has been cancelled`,
      lead: 'your consultation appointment has been cancelled. If you have questions, please contact the branch.',
    },
  }[kind];
  const copy = locale === 'de' ? de : en;
  const message = renderMail(params.to, copy.subject, {
    paragraphs: [
      locale === 'de' ? `Guten Tag ${params.name},` : `Hello ${params.name},`,
      locale === 'de' ? `${copy.lead[0]!.toUpperCase()}${copy.lead.slice(1)}` : copy.lead,
      ...(kind === 'appointment_cancelled'
        ? []
        : [
            locale === 'de'
              ? 'Im Anhang finden Sie den Termin für Ihren Kalender.'
              : 'The appointment for your calendar is attached.',
          ]),
    ],
    details:
      locale === 'de'
        ? [
            ['Termin', time],
            ['Filiale', place],
          ]
        : [
            ['Appointment', time],
            ['Branch', place],
          ],
    footer:
      locale === 'de'
        ? `Diese E-Mail wurde automatisch versendet, weil Sie bei ${branch.tenantName} einen Termin angefragt haben.`
        : `This email was sent automatically because you requested an appointment at ${branch.tenantName}.`,
  });
  return {
    ...message,
    attachments: [
      {
        filename: 'termin.ics',
        content: params.ics,
        contentType: `text/calendar; charset=utf-8; method=${kind === 'appointment_cancelled' ? 'CANCEL' : 'PUBLISH'}`,
      },
    ],
  };
}

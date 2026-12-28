/**
 * Texts of lead notifications: staff email and SMS (new request, escalation) and the
 * customer confirmation. SMS never contain customer data, only the branch and the link.
 */
import {
  fillText,
  STANDARD_MAIL,
  STANDARD_TEXTS,
  TIME_WINDOW_HOURS,
  type FormMail,
  type Locale,
  type LocalText,
  type TimeWindow,
} from '@showflow/shared';
import {
  branchClock,
  branchDate,
  branchDateTime,
  branchDay,
  branchTime,
} from '@showflow/shared/branch';

import type { MailMessage } from '../mail/mailer.js';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const WINDOW_LABELS: Record<Locale, Record<TimeWindow, string>> = {
  de: { morning: 'Vormittag', midday: 'Mittag', afternoon: 'Nachmittag', evening: 'Abend' },
  en: { morning: 'Morning', midday: 'Midday', afternoon: 'Afternoon', evening: 'Evening' },
};

/** "15:00 Uhr" in German for countries with a 24-hour clock. */
const clockText = (clock: string, locale: Locale) =>
  locale === 'de' && !/m\.?$/i.test(clock) ? `${clock} Uhr` : clock;

export function timeWindowLabel(window: TimeWindow, locale: Locale, country = 'DE'): string {
  const [from, to] = TIME_WINDOW_HOURS[window].map((hour) =>
    branchTime(`${String(hour).padStart(2, '0')}:00`, country),
  );
  return `${WINDOW_LABELS[locale][window]} (${clockText(`${from}–${to}`, locale)})`;
}

/** Day and time a customer would like, in the format of the branch. */
function wishText(
  wish: {
    preferredDate: string | null;
    timeWindow: TimeWindow | null;
    preferredTime?: string | null;
  },
  locale: Locale,
  country: string,
): string | null {
  const parts = [
    wish.preferredDate && branchDate(wish.preferredDate, country),
    wish.preferredTime && clockText(branchTime(wish.preferredTime, country), locale),
    // A time of day without a day is still worth telling the branch.
    wish.timeWindow && timeWindowLabel(wish.timeWindow, locale, country),
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : null;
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
    ...body.paragraphs.map((p) => `<p>${escapeHtml(p).replace(/\r?\n/g, '<br>')}</p>`),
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
  /** Exact local time instead of a time of day; only custom forms ask for it. */
  preferredTime?: string | null;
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
  /** Decides how days and times are written. */
  country: string;
}

const branchName = (b: BranchInfo, locale: Locale) =>
  b.locationName ?? (locale === 'de' ? 'ohne Filiale' : 'no branch');

const interestRow = (lead: LeadInfo, standardLabel: string): Array<[string, string]> =>
  lead.interest ? [[lead.interestLabel ?? standardLabel, lead.interest]] : [];

const repeatNote = (lead: LeadInfo, branch: BranchInfo, locale: Locale): string[] => {
  if (!lead.duplicateOf) return [];
  const first = branchDateTime(lead.duplicateOf, branch.timeZone, branch.country);
  return [
    locale === 'de'
      ? `Wiederholte Anfrage: dieselbe Person hat am ${first} schon angefragt.`
      : `Repeat request: the same person already asked on ${first}.`,
  ];
};

function staffDetails(lead: LeadInfo, branch: BranchInfo, locale: Locale): Array<[string, string]> {
  const de = locale === 'de';
  const time = wishText(lead, locale, branch.country);
  return [
    ['Name', lead.name],
    [de ? 'Telefon' : 'Phone', lead.phone],
    [de ? 'E-Mail' : 'Email', lead.email],
    ...(time ? ([[de ? 'Wunschtermin' : 'Preferred time', time]] as Array<[string, string]>) : []),
    ...interestRow(lead, de ? 'Interesse' : 'Interested in'),
    [de ? 'Filiale' : 'Branch', branchName(branch, locale)],
    [
      de ? 'Eingegangen' : 'Received',
      branchDateTime(lead.createdAt, branch.timeZone, branch.country),
    ],
    [de ? 'Kanal' : 'Channel', lead.channel],
  ];
}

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
      paragraphs: [intro, ...repeatNote(lead, branch, locale)],
      details: staffDetails(lead, branch, locale),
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
    paragraphs: [intro, ...repeatNote(lead, branch, locale)],
    details: staffDetails(lead, branch, locale),
    action: { label: 'Acknowledge request', url: params.ackUrl },
    footer: `You receive this message as a contact person of ${branch.tenantName}.`,
  });
}

/** The request for an extra recipient of the form: for information, nothing to acknowledge. */
export function copyEmail(params: {
  to: string;
  locale: Locale;
  lead: LeadInfo;
  branch: BranchInfo;
}): MailMessage {
  const { lead, branch, locale } = params;
  const where = branchName(branch, locale);
  const de = locale === 'de';
  return renderMail(
    params.to,
    de
      ? `Kopie: neue Anfrage für ${where}: ${lead.name}`
      : `Copy: new request for ${where}: ${lead.name}`,
    {
      paragraphs: [
        de
          ? `Für ${where} ist eine neue Terminanfrage eingegangen. Die zuständigen Ansprechpartner werden gesondert benachrichtigt. Diese Kopie dient nur Ihrer Information.`
          : `A new appointment request for ${where} has arrived. The responsible contact persons are notified separately. This copy is for your information only.`,
        ...repeatNote(lead, branch, locale),
      ],
      details: staffDetails(lead, branch, locale),
      footer: de
        ? `Sie erhalten diese Nachricht als weiterer Empfänger eines Formulars von ${branch.tenantName}.`
        : `You receive this message as an extra recipient of a form of ${branch.tenantName}.`,
    },
  );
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

/**
 * Confirms that the request arrived. The form's own subject and text replace the standard
 * ones; greeting, details and footer stay. The email has one language: an own text that exists
 * in German only makes all of it German.
 */
export function customerEmail(params: {
  locale: Locale;
  lead: LeadInfo;
  branch: BranchInfo;
  ics: string | null;
  mail: FormMail;
  /** What the form promises on its thank-you page. */
  responseTime: LocalText;
}): MailMessage {
  const { lead, branch, mail } = params;
  const main = mail.text.de || mail.text.en ? mail.text : mail.subject;
  const locale = main.de && !main[params.locale] ? 'de' : params.locale;
  const time = wishText(lead, locale, branch.country);
  const where = branch.locationName ?? branch.tenantName;
  const own = (text: string) =>
    fillText(text, {
      name: lead.name,
      company: branch.tenantName,
      branch: where,
      responseTime: params.responseTime[locale] || STANDARD_TEXTS[locale].responseTime,
    });
  const subject = own(mail.subject[locale] || STANDARD_MAIL.subject[locale])
    .replace(/\s+/g, ' ')
    .trim();
  // An empty line starts a new paragraph.
  const text = own(mail.text[locale] || STANDARD_MAIL.text[locale])
    .split(/(?:\r?\n[^\S\n]*){2,}/)
    .filter(Boolean);
  const attachments = params.ics
    ? [{ filename: 'termin.ics', content: params.ics, contentType: 'text/calendar; charset=utf-8' }]
    : undefined;
  const message =
    locale === 'de'
      ? renderMail(lead.email, subject, {
          paragraphs: [
            `Guten Tag ${lead.name},`,
            ...text,
            ...(params.ics
              ? ['Im Anhang finden Sie einen vorläufigen Kalendereintrag für Ihren Wunschtermin.']
              : []),
            ...(lead.preferredTime
              ? ['Der Termin gilt erst, wenn die Filiale ihn bestätigt.']
              : []),
          ],
          details: [
            ['Filiale', branch.address ? `${where}, ${branch.address}` : where],
            ...(time ? ([['Wunschtermin', time]] as Array<[string, string]>) : []),
            ...interestRow(lead, 'Interesse'),
          ],
          footer: `Diese E-Mail wurde automatisch versendet, weil Sie auf der Website von ${branch.tenantName} einen Termin angefragt haben.`,
        })
      : renderMail(lead.email, subject, {
          paragraphs: [
            `Hello ${lead.name},`,
            ...text,
            ...(params.ics
              ? ['A provisional calendar entry for your preferred time is attached.']
              : []),
            ...(lead.preferredTime
              ? ['The appointment is only booked once the branch confirms it.']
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
  | 'appointment_scheduled'
  | 'appointment_updated'
  | 'appointment_cancelled'
  | 'appointment_reminder';

/** "21.12.2026, 14:00–15:00 Uhr" in the zone and format of the branch. */
export function appointmentTime(
  start: Date,
  end: Date,
  branch: BranchInfo,
  locale: Locale,
): string {
  const { timeZone, country } = branch;
  const range = `${branchClock(start, timeZone, country)}–${branchClock(end, timeZone, country)}`;
  return `${branchDay(start, timeZone, country)}, ${clockText(range, locale)}`;
}

/** Appointment booked, moved, cancelled or coming up. */
export function appointmentEmail(params: {
  kind: AppointmentMessageKind;
  locale: Locale;
  to: string;
  name: string;
  start: Date;
  end: Date;
  branch: BranchInfo;
  ics: string;
  /** Page where the customer cancels or asks for another time. */
  url: string | null;
}): MailMessage {
  const { kind, locale, branch } = params;
  const where = branch.locationName ?? branch.tenantName;
  const time = appointmentTime(params.start, params.end, branch, locale);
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
    appointment_reminder: {
      subject: `Erinnerung: Ihr Termin bei ${branch.tenantName} am ${time}`,
      lead: 'wir erinnern Sie an Ihren Beratungstermin und freuen uns auf Ihren Besuch.',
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
    appointment_reminder: {
      subject: `Reminder: your appointment at ${branch.tenantName} on ${time}`,
      lead: 'this is a reminder of your consultation appointment. We look forward to your visit.',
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
      ...(params.url
        ? [
            locale === 'de'
              ? 'Sie können nicht kommen? Über den Link sagen Sie den Termin ab oder fragen eine andere Zeit an.'
              : 'Can you not make it? Use the link to cancel or to ask for another time.',
          ]
        : []),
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
    ...(params.url
      ? {
          action: {
            label: locale === 'de' ? 'Termin absagen oder verschieben' : 'Cancel or reschedule',
            url: params.url,
          },
        }
      : {}),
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

/** To the branch: the customer cancelled or asks for another time. */
export function customerReplyEmail(params: {
  to: string;
  locale: Locale;
  kind: 'customer_cancelled' | 'customer_reschedule';
  lead: LeadInfo;
  appointment: {
    startsAt: Date;
    endsAt: Date;
    rescheduleDay: string | null;
    rescheduleWindow: TimeWindow | null;
    rescheduleMessage: string | null;
  };
  branch: BranchInfo;
  url: string;
}): MailMessage {
  const { locale, lead, appointment: a, branch } = params;
  const de = locale === 'de';
  const cancelled = params.kind === 'customer_cancelled';
  const time = appointmentTime(a.startsAt, a.endsAt, branch, locale);
  const wish = wishText(
    { preferredDate: a.rescheduleDay, timeWindow: a.rescheduleWindow },
    locale,
    branch.country,
  );
  const row = (label: string, value: string | null): Array<[string, string]> =>
    value ? [[label, value]] : [];
  return renderMail(
    params.to,
    cancelled
      ? de
        ? `Termin abgesagt: ${lead.name}, ${time}`
        : `Appointment cancelled: ${lead.name}, ${time}`
      : de
        ? `Andere Zeit gewünscht: ${lead.name}`
        : `Another time requested: ${lead.name}`,
    {
      paragraphs: [
        cancelled
          ? de
            ? 'Der Termin wurde über den Link in der E-Mail abgesagt. Die Anfrage bleibt offen.'
            : 'The appointment was cancelled with the link in the email. The request stays open.'
          : de
            ? 'Für diesen Termin wird eine andere Zeit gewünscht. Der bisherige Termin gilt, bis Sie ihn verschieben.'
            : 'Another time is requested for this appointment. The current appointment stands until you move it.',
      ],
      details: [
        ...row('Name', lead.name),
        ...row(de ? 'Telefon' : 'Phone', lead.phone),
        ...row(de ? 'E-Mail' : 'Email', lead.email),
        ...row(de ? 'Termin' : 'Appointment', time),
        ...row(de ? 'Filiale' : 'Branch', branch.locationName),
        ...(cancelled
          ? []
          : [
              ...row(de ? 'Wunschtermin' : 'Requested time', wish),
              ...row(de ? 'Nachricht' : 'Message', a.rescheduleMessage),
            ]),
      ],
      action: { label: de ? 'Anfrage öffnen' : 'Open request', url: params.url },
      footer: de
        ? `Sie erhalten diese Nachricht als Ansprechpartner von ${branch.tenantName}.`
        : `You receive this message as a contact person of ${branch.tenantName}.`,
    },
  );
}

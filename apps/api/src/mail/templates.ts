import type { Locale } from '@showflow/shared';

import type { MailMessage } from './mailer.js';

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** German date and time in Europe/Berlin, e.g. "28.12.2026, 14:30". */
export function formatDateTime(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === 'de' ? 'de-DE' : 'en-GB', {
    timeZone: 'Europe/Berlin',
    dateStyle: 'medium',
    timeStyle: 'short',
    hourCycle: 'h23',
  }).format(date);
}

function render(
  to: string,
  subject: string,
  paragraphs: string[],
  action: { label: string; url: string },
  footer: string,
): MailMessage {
  const text = [...paragraphs, `${action.label}: ${action.url}`, '', footer].join('\n\n');
  const html = [
    ...paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`),
    `<p><a href="${escapeHtml(action.url)}">${escapeHtml(action.label)}</a></p>`,
    `<p style="color:#666666">${escapeHtml(footer)}</p>`,
  ].join('\n');
  return { to, subject, text, html };
}

export function invitationEmail(params: {
  to: string;
  locale: Locale;
  tenantName: string;
  inviterName: string | null;
  url: string;
  expiresAt: Date;
}): MailMessage {
  const expires = formatDateTime(params.expiresAt, params.locale);
  if (params.locale === 'en') {
    return render(
      params.to,
      `Invitation to ${params.tenantName} on Showflow`,
      [
        params.inviterName
          ? `${params.inviterName} has invited you to join ${params.tenantName} on Showflow.`
          : `You have been invited to join ${params.tenantName} on Showflow.`,
        `The invitation is valid until ${expires}.`,
      ],
      { label: 'Accept invitation', url: params.url },
      'If you did not expect this invitation, you can ignore this email.',
    );
  }
  return render(
    params.to,
    `Einladung zu ${params.tenantName} bei Showflow`,
    [
      params.inviterName
        ? `${params.inviterName} hat Sie eingeladen, ${params.tenantName} bei Showflow beizutreten.`
        : `Sie wurden eingeladen, ${params.tenantName} bei Showflow beizutreten.`,
      `Die Einladung ist gültig bis ${expires} Uhr.`,
    ],
    { label: 'Einladung annehmen', url: params.url },
    'Wenn Sie diese Einladung nicht erwartet haben, können Sie diese E-Mail ignorieren.',
  );
}

export function webhookFailedEmail(params: {
  to: string;
  locale: Locale;
  tenantName: string;
  webhookName: string;
  formName: string;
  url: string;
}): MailMessage {
  const { webhookName, formName } = params;
  if (params.locale === 'en') {
    return render(
      params.to,
      `Webhook "${webhookName}" is not working`,
      [
        `Showflow could not send a request from the form "${formName}" to the webhook "${webhookName}" and has stopped trying for this request.`,
        'The request itself is stored in Showflow. Please check the webhook in the "Connections" tab of the form; the reason is listed there.',
        'You will not get another email about this while the problem lasts.',
      ],
      { label: 'Open form', url: params.url },
      `You receive this message as the owner of ${params.tenantName}.`,
    );
  }
  return render(
    params.to,
    `Verknüpfung „${webhookName}“ funktioniert nicht`,
    [
      `Showflow konnte eine Anfrage aus dem Formular „${formName}“ nicht an die Verknüpfung „${webhookName}“ senden und versucht es für diese Anfrage nicht weiter.`,
      'Die Anfrage selbst ist in Showflow gespeichert. Bitte prüfen Sie die Verknüpfung im Formular unter „Verknüpfungen“; dort steht auch der Grund.',
      'Solange die Störung anhält, erhalten Sie dazu keine weitere E-Mail.',
    ],
    { label: 'Formular öffnen', url: params.url },
    `Sie erhalten diese Nachricht als Inhaber von ${params.tenantName}.`,
  );
}

/** Numbers only: names of customers do not belong into an unencrypted email. */
export function followUpDigestEmail(params: {
  to: string;
  locale: Locale;
  tenantName: string;
  dueToday: number;
  overdue: number;
  url: string;
}): MailMessage | null {
  const { dueToday, overdue } = params;
  const total = dueToday + overdue;
  if (total === 0) return null;
  if (params.locale === 'en') {
    return render(
      params.to,
      total === 1 ? '1 follow-up is due' : `${total} follow-ups are due`,
      [`Due today: ${dueToday}`, ...(overdue > 0 ? [`Overdue: ${overdue}`] : [])],
      { label: 'Open follow-ups', url: params.url },
      `You receive this message because you are responsible for follow-ups at ${params.tenantName}.`,
    );
  }
  return render(
    params.to,
    total === 1 ? '1 Wiedervorlage ist fällig' : `${total} Wiedervorlagen sind fällig`,
    [`Heute fällig: ${dueToday}`, ...(overdue > 0 ? [`Überfällig: ${overdue}`] : [])],
    { label: 'Wiedervorlagen öffnen', url: params.url },
    `Sie erhalten diese Nachricht, weil Sie bei ${params.tenantName} für Wiedervorlagen zuständig sind.`,
  );
}

export function passwordResetEmail(params: {
  to: string;
  locale: Locale;
  url: string;
  expiresAt: Date;
}): MailMessage {
  const expires = formatDateTime(params.expiresAt, params.locale);
  if (params.locale === 'en') {
    return render(
      params.to,
      'Reset your Showflow password',
      [
        'We received a request to reset the password for your Showflow account.',
        `The link is valid until ${expires} and can be used once.`,
      ],
      { label: 'Set a new password', url: params.url },
      'If you did not request this, you can ignore this email. Your password stays unchanged.',
    );
  }
  return render(
    params.to,
    'Showflow-Passwort zurücksetzen',
    [
      'Wir haben eine Anfrage erhalten, das Passwort Ihres Showflow-Kontos zurückzusetzen.',
      `Der Link ist bis ${expires} Uhr gültig und kann einmal verwendet werden.`,
    ],
    { label: 'Neues Passwort festlegen', url: params.url },
    'Wenn Sie das nicht angefordert haben, können Sie diese E-Mail ignorieren. Ihr Passwort bleibt unverändert.',
  );
}

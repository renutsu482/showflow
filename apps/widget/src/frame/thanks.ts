import { branchDate } from '@showflow/shared/branch';
import {
  fillText,
  STANDARD_TEXTS,
  type AnswerValue,
  type FormField,
  type LocalText,
} from '@showflow/shared/constants';

import { el } from './dom';
import { localText, type Messages } from './i18n';
import type { FormConfig, LeadRequest } from './types';

/** What the thank-you page knows about the request. */
export type SentRequest = Pick<
  LeadRequest,
  'locationId' | 'name' | 'preferredDate' | 'timeWindow' | 'interest' | 'answers'
>;

/** Replaces the form after sending. Expects the design to be applied. */
export function renderThanks(
  root: HTMLElement,
  config: FormConfig,
  t: Messages,
  sent: SentRequest,
): void {
  const { texts, thanks, locale } = config;
  const location = config.locations.find((l) => l.id === sent.locationId);
  const branch = location?.name ?? '';

  const text = (own: LocalText, standard: 'successTitle' | 'successText') => {
    // An English page may show the German text: the response time follows the shown language.
    const shown = own.de && !own[locale] ? 'de' : locale;
    return fillText(localText(own, locale, t[standard]), {
      name: sent.name,
      company: config.company,
      branch,
      responseTime: thanks.responseTime[shown] || STANDARD_TEXTS[shown].responseTime,
    });
  };

  const day = (iso: string) =>
    new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${iso}T00:00:00Z`));

  /** A choice in the shown language; the request has the German text. */
  const option = (field: FormField, value: string) => {
    const found = field.options.find((o) => o.de === value);
    return found ? localText(found, locale, value) : value;
  };

  const answer = (field: FormField, value: AnswerValue | undefined): string => {
    if (value === undefined) return '';
    if (typeof value === 'boolean') return value ? t.yes : t.no;
    if (typeof value === 'number') {
      return value.toLocaleString(locale === 'en' ? 'en-GB' : 'de-DE', {
        maximumFractionDigits: 20,
      });
    }
    if (Array.isArray(value)) return value.map((v) => option(field, v)).join(', ');
    return field.type === 'date' ? day(value) : option(field, value);
  };

  /** Label and value; without contact details, which others near the screen could read. */
  const entry = (field: FormField): [string, string] => {
    const label = (standard = '') => localText(field.label, locale, standard);
    switch (field.type) {
      case 'locationId':
        return [label(t.location), branch];
      case 'preferredDate':
        return [
          label(t.preferredDate),
          [
            sent.preferredDate &&
              (location?.country
                ? branchDate(sent.preferredDate, location.country)
                : day(sent.preferredDate)),
            sent.timeWindow && t.timeWindows[sent.timeWindow],
          ]
            .filter(Boolean)
            .join(', '),
        ];
      case 'interest':
        return [label(t.interest), sent.interest ? option(field, sent.interest) : ''];
      default:
        return [label(), answer(field, sent.answers[field.id])];
    }
  };

  const summary = thanks.showSummary
    ? config.fields.map(entry).filter(([, value]) => value !== '')
    : [];

  root.replaceChildren(
    el(
      'div',
      { class: 'success', role: 'status' },
      el('h1', { class: 'title', text: text(texts.thanksTitle, 'successTitle') }),
      el('p', { text: text(texts.thanksText, 'successText') }),
      summary.length > 0 &&
        el(
          'dl',
          { class: 'summary' },
          ...summary.map(([label, value]) =>
            el('div', {}, el('dt', { text: label }), el('dd', { text: value })),
          ),
        ),
    ),
  );
}

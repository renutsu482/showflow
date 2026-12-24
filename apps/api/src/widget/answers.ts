import {
  isHidden,
  isQuestion,
  MAX_HIDDEN_VALUE,
  storable,
  visibleFields,
  type AnswerValue,
  type FormField,
  type LeadAnswer,
} from '@showflow/shared';

import { isCalendarDate } from './dates.js';

const MAX_TEXT = 200;
const MAX_LONG_TEXT = 2000;

export type AnswerResult =
  { ok: true; answers: LeadAnswer[] } | { ok: false; issues: { path: string; message: string }[] };

/** The checked value, null when nothing was answered, undefined when it is not acceptable. */
function readValue(field: FormField, raw: unknown): AnswerValue | null | undefined {
  if (raw === undefined || raw === null) return null;
  switch (field.type) {
    case 'checkbox':
      return typeof raw === 'boolean' ? raw : undefined;
    case 'number':
      return typeof raw === 'number' && Number.isFinite(raw) ? raw : undefined;
    case 'multiselect': {
      if (!Array.isArray(raw)) return undefined;
      const known = field.options.map((o) => o.de);
      if (!raw.every((v) => known.includes(v as string))) return undefined;
      return raw.length > 0 ? known.filter((v) => raw.includes(v)) : null;
    }
    default: {
      if (typeof raw !== 'string') return undefined;
      const value = storable(raw).trim();
      if (!value) return null;
      if (field.type === 'select') {
        return field.options.some((o) => o.de === value) ? value : undefined;
      }
      if (field.type === 'date') {
        return /^\d{4}-\d{2}-\d{2}$/.test(value) && isCalendarDate(value) ? value : undefined;
      }
      return value.length <= (field.type === 'textarea' ? MAX_LONG_TEXT : MAX_TEXT)
        ? value
        : undefined;
    }
  }
}

/**
 * The value of a hidden field, else its default. Never an issue: the visitor could not fix it.
 * Characters that PostgreSQL cannot store in JSON (NUL, half emojis) are dropped.
 */
function readHidden(field: FormField, raw: unknown): string {
  const value =
    typeof raw === 'string'
      ? [...raw.replace(/[\p{Cc}\p{Cs}]/gu, '').trim()].slice(0, MAX_HIDDEN_VALUE).join('')
      : '';
  return value || (field.defaultValue ?? '');
}

/** Ids of the fields that the visitor saw with these answers; the widget uses the same rule. */
export function shownFields(
  fields: FormField[],
  raw: Record<string, unknown>,
  interest: string | null,
): Set<string> {
  const own = fields
    .filter((f) => isQuestion(f.type) && Object.hasOwn(raw, f.id))
    .map((f) => [f.id, readValue(f, raw[f.id])]);
  return visibleFields(fields, { ...Object.fromEntries(own), interest });
}

/**
 * Checks the answers to a form's own questions. They are stored with the question as it
 * was asked, so later changes of the form do not alter them. An answer to a question that
 * was removed after the customer opened the form is an issue too, so it is not lost silently.
 * Answers to questions that are not shown are dropped, whatever they are.
 */
const isEmpty = (raw: unknown) =>
  raw === null ||
  raw === undefined ||
  raw === false ||
  (typeof raw === 'string' && !raw.trim()) ||
  (Array.isArray(raw) && raw.length === 0);

export function readAnswers(
  fields: FormField[],
  raw: Record<string, unknown>,
  hidden: Record<string, unknown> = {},
  shown = shownFields(fields, raw, null),
): AnswerResult {
  const answers: LeadAnswer[] = [];
  const issues: { path: string; message: string }[] = [];
  for (const [id, value] of Object.entries(raw)) {
    if (!isEmpty(value) && !fields.some((f) => isQuestion(f.type) && f.id === id)) {
      issues.push({ path: `answers.${id}`, message: 'Unknown question' });
    }
  }
  for (const field of fields) {
    if (isHidden(field.type)) {
      const value = readHidden(
        field,
        Object.hasOwn(hidden, field.id) ? hidden[field.id] : undefined,
      );
      if (value) {
        answers.push({ fieldId: field.id, type: field.type, label: field.label.de, value });
      }
      continue;
    }
    if (!isQuestion(field.type) || !shown.has(field.id)) continue;
    const path = `answers.${field.id}`;
    const value = readValue(field, Object.hasOwn(raw, field.id) ? raw[field.id] : undefined);
    if (value === undefined) issues.push({ path, message: 'Invalid answer' });
    else if (field.required && (value === null || value === false)) {
      issues.push({ path, message: 'Required' });
    } else if (value !== null) {
      answers.push({ fieldId: field.id, type: field.type, label: field.label.de, value });
    }
  }
  return issues.length > 0 ? { ok: false, issues } : { ok: true, answers };
}

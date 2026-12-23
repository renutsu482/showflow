import {
  isBuiltIn,
  isContent,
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
      const value = raw.trim();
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
 * Checks the answers to a form's own questions. They are stored with the question as it
 * was asked, so later changes of the form do not alter them. An answer to a question that
 * was removed after the customer opened the form is an issue too, so it is not lost silently.
 */
const isEmpty = (raw: unknown) =>
  raw === null ||
  raw === undefined ||
  raw === false ||
  (typeof raw === 'string' && !raw.trim()) ||
  (Array.isArray(raw) && raw.length === 0);

export function readAnswers(fields: FormField[], raw: Record<string, unknown>): AnswerResult {
  const answers: LeadAnswer[] = [];
  const issues: { path: string; message: string }[] = [];
  const questions = fields.filter((f) => !isBuiltIn(f.type) && !isContent(f.type));
  for (const [id, value] of Object.entries(raw)) {
    if (!isEmpty(value) && !questions.some((f) => f.id === id)) {
      issues.push({ path: `answers.${id}`, message: 'Unknown question' });
    }
  }
  for (const field of questions) {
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

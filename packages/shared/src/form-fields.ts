import { z } from 'zod';

import {
  CONTENT_TYPES,
  DEFAULT_INTEREST_OPTIONS,
  LOCKED_FIELDS,
  MAX_FIELD_OPTIONS,
  MAX_FORM_FIELDS,
  QUESTION_TYPES,
  REMOVABLE_FIELDS,
  type FormField,
  type FormFieldType,
  type FormTexts,
  type LocalText,
} from './constants.js';

const includes = (list: readonly string[], value: string) => list.includes(value);

/** Built-in fields map to their own lead columns; there is at most one of each. */
export const isBuiltIn = (type: FormFieldType) =>
  includes(LOCKED_FIELDS, type) || includes(REMOVABLE_FIELDS, type);
export const isLocked = (type: FormFieldType) => includes(LOCKED_FIELDS, type);
export const isContent = (type: FormFieldType) => includes(CONTENT_TYPES, type);
export const hasOptions = (type: FormFieldType) =>
  type === 'select' || type === 'multiselect' || type === 'interest';

/** German is the main language; an empty English text falls back to it. */
const localText = (max: number) =>
  z.object({ de: z.string().trim().max(max), en: z.string().trim().max(max) });

const QUESTION_ID = /^f_[a-z0-9]{8,20}$/;

const fieldSchema = z
  .object({
    id: z.string().max(30),
    type: z.enum([...LOCKED_FIELDS, ...REMOVABLE_FIELDS, ...QUESTION_TYPES, ...CONTENT_TYPES]),
    label: localText(1000),
    help: localText(300),
    required: z.boolean(),
    options: z.array(localText(60)).max(MAX_FIELD_OPTIONS),
  })
  .superRefine((field, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });
    if (isBuiltIn(field.type) ? field.id !== field.type : !QUESTION_ID.test(field.id)) {
      issue('id', 'Invalid field id');
    }
    if (!isBuiltIn(field.type) && !field.label.de) issue('label', 'German text required');
    if (field.type !== 'paragraph' && Math.max(field.label.de.length, field.label.en.length) > 200)
      issue('label', 'Too long');
    if (hasOptions(field.type)) {
      const values = field.options.map((o) => o.de);
      if (values.length === 0 || values.includes('')) issue('options', 'German option required');
      else if (new Set(values).size !== values.length) issue('options', 'Options must differ');
    }
  })
  .transform((field) => ({
    ...field,
    required: isLocked(field.type) || (field.required && !isContent(field.type)),
    options: hasOptions(field.type) ? field.options : [],
  }));

/** The form in display order. The consent block always follows it and is not part of the list. */
export const formFieldListSchema: z.ZodType<FormField[], unknown> = z
  .array(fieldSchema)
  .max(MAX_FORM_FIELDS)
  .superRefine((fields, ctx) => {
    const ids = fields.map((f) => f.id);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: 'custom', message: 'Field ids must differ' });
    }
    for (const id of LOCKED_FIELDS) {
      if (!ids.includes(id)) ctx.addIssue({ code: 'custom', message: `Missing field: ${id}` });
    }
  });

export const formTextsSchema: z.ZodType<FormTexts, unknown> = z.object({
  title: localText(120),
  intro: localText(500),
  button: localText(40),
  thanksTitle: localText(120),
  thanksText: localText(500),
});

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** WCAG contrast ratio of a #rrggbb color on white (and of white text on it). */
export function contrastOnWhite(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

export const isAccentColor = (value: string) =>
  HEX_COLOR.test(value) && contrastOnWhite(value) >= 4.5;

export const accentColorSchema = z
  .string()
  .refine(isAccentColor, 'Needs a contrast of at least 4.5:1 on white');

const empty = (): LocalText => ({ de: '', en: '' });

export const EMPTY_FORM_TEXTS: FormTexts = {
  title: empty(),
  intro: empty(),
  button: empty(),
  thanksTitle: empty(),
  thanksText: empty(),
};

/** A built-in field with the widget's standard texts. */
export const builtInField = (
  type: (typeof LOCKED_FIELDS)[number] | (typeof REMOVABLE_FIELDS)[number],
): FormField => ({
  id: type,
  type,
  label: empty(),
  help: empty(),
  required: isLocked(type),
  options: type === 'interest' ? DEFAULT_INTEREST_OPTIONS.map((de) => ({ de, en: '' })) : [],
});

export const DEFAULT_FORM_FIELDS: FormField[] = (
  ['locationId', 'preferredDate', 'interest', 'name', 'email', 'phone'] as const
).map(builtInField);

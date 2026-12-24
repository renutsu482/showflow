import { z } from 'zod';

import {
  BUTTON_POSITIONS,
  CONDITION_SOURCES,
  CONTENT_TYPES,
  contrast,
  DEFAULT_INTEREST_OPTIONS,
  FIELD_SIZES,
  FIELD_WIDTHS,
  FORM_FONTS,
  FORM_SPACINGS,
  FORM_WIDTH,
  HIDDEN_TYPES,
  isHttpsUrl,
  LABEL_POSITIONS,
  LOCKED_FIELDS,
  MAX_FIELD_OPTIONS,
  MAX_FORM_FIELDS,
  MAX_HIDDEN_VALUE,
  MIN_CONTRAST,
  PARAM_NAME,
  PLACEHOLDER_TYPES,
  QUESTION_TYPES,
  REMOVABLE_FIELDS,
  type FormDesign,
  type FormField,
  type FormFieldType,
  type FormMail,
  type FormTexts,
  type FormThanks,
  type LocalText,
} from './constants.js';

const includes = (list: readonly string[], value: string) => list.includes(value);

/** Built-in fields map to their own lead columns; there is at most one of each. */
export const isBuiltIn = (type: FormFieldType) =>
  includes(LOCKED_FIELDS, type) || includes(REMOVABLE_FIELDS, type);
export const isLocked = (type: FormFieldType) => includes(LOCKED_FIELDS, type);
export const isContent = (type: FormFieldType) => includes(CONTENT_TYPES, type);
export const isHidden = (type: FormFieldType) => includes(HIDDEN_TYPES, type);
/** Own questions, which visitors answer. */
export const isQuestion = (type: FormFieldType) => includes(QUESTION_TYPES, type);
export const isConditionSource = (type: FormFieldType) => includes(CONDITION_SOURCES, type);
/** Required built-in fields are always shown; hidden ones never are. */
export const canHaveCondition = (type: FormFieldType) => !isLocked(type) && !isHidden(type);
/** Answers a condition can ask for. */
export const conditionValues = (source: FormField): string[] =>
  source.type === 'checkbox' ? ['true'] : source.options.map((o) => o.de);
export const isParamName = (value: string) => PARAM_NAME.test(value);
export const hasOptions = (type: FormFieldType) =>
  type === 'select' || type === 'multiselect' || type === 'interest';
export const hasPlaceholder = (type: FormFieldType) => includes(PLACEHOLDER_TYPES, type);

const empty = (): LocalText => ({ de: '', en: '' });

/** German is the main language; an empty English text falls back to it. */
const localText = (max: number) =>
  z.object({ de: z.string().trim().max(max), en: z.string().trim().max(max) });

const QUESTION_ID = /^f_[a-z0-9]{8,20}$/;

const fieldSchema = z
  .object({
    id: z.string().max(30),
    type: z.enum([
      ...LOCKED_FIELDS,
      ...REMOVABLE_FIELDS,
      ...QUESTION_TYPES,
      ...CONTENT_TYPES,
      ...HIDDEN_TYPES,
    ]),
    label: localText(1000),
    help: localText(300),
    required: z.boolean(),
    options: z.array(localText(60)).max(MAX_FIELD_OPTIONS),
    width: z.enum(FIELD_WIDTHS).default('full'),
    placeholder: localText(100).default(empty),
    param: z.string().trim().max(60).optional(),
    defaultValue: z.string().trim().max(MAX_HIDDEN_VALUE).optional(),
    showIf: z
      .object({
        fieldId: z.string().max(30),
        values: z.array(z.string().trim().min(1).max(60)).min(1).max(MAX_FIELD_OPTIONS),
      })
      .nullish(),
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
    if (field.showIf && !canHaveCondition(field.type)) {
      issue('showIf', 'This field cannot have a condition');
    }
    if (isHidden(field.type) && !isParamName(field.param ?? '')) {
      issue('param', 'Invalid parameter name');
    }
    if (hasOptions(field.type)) {
      const values = field.options.map((o) => o.de);
      if (values.length === 0 || values.includes('')) issue('options', 'German option required');
      else if (new Set(values).size !== values.length) issue('options', 'Options must differ');
    }
  })
  .transform(({ param, defaultValue, showIf, ...field }) => ({
    ...field,
    required:
      isLocked(field.type) || (field.required && !isContent(field.type) && !isHidden(field.type)),
    options: hasOptions(field.type) ? field.options : [],
    placeholder: hasPlaceholder(field.type) ? field.placeholder : empty(),
    ...(isHidden(field.type) ? { param: param!, defaultValue: defaultValue ?? '' } : {}),
    ...(showIf ? { showIf } : {}),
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
    const params = fields.flatMap((f) => (f.param === undefined ? [] : [f.param]));
    if (new Set(params).size !== params.length) {
      ctx.addIssue({ code: 'custom', message: 'Parameters must differ' });
    }
    fields.forEach(({ showIf }, index) => {
      if (!showIf) return;
      const source = fields.slice(0, index).find((f) => f.id === showIf.fieldId);
      const known = source && isConditionSource(source.type) ? conditionValues(source) : [];
      if (!showIf.values.every((value) => known.includes(value))) {
        ctx.addIssue({
          code: 'custom',
          path: [index, 'showIf'],
          message: 'Needs an answer to an earlier choice',
        });
      }
    });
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

export const formThanksSchema: z.ZodType<FormThanks, unknown> = z.object({
  responseTime: localText(60),
  showSummary: z.boolean(),
  redirectUrl: z
    .string()
    .trim()
    .max(2000)
    .refine((url) => !url || isHttpsUrl(url), 'Needs an https address'),
});

export const formMailSchema: z.ZodType<FormMail, unknown> = z.object({
  // A line break could add headers to the email.
  subject: localText(150).refine(({ de, en }) => !/\p{Cc}/u.test(de + en), 'Only one line of text'),
  text: localText(2000),
});

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export const isHexColor = (value: string) => HEX_COLOR.test(value);

/** The button has white text. */
export const isAccentColor = (value: string) =>
  isHexColor(value) && contrast(value, '#ffffff') >= MIN_CONTRAST;

export const accentColorSchema = z
  .string()
  .refine(isAccentColor, 'Needs a contrast of at least 4.5:1 on white');

const color = z.string().refine(isHexColor, 'Invalid color');

export const formDesignSchema: z.ZodType<FormDesign, unknown> = z
  .object({
    width: z.number().int().min(FORM_WIDTH.min).max(FORM_WIDTH.max),
    fieldSize: z.enum(FIELD_SIZES),
    spacing: z.enum(FORM_SPACINGS),
    radius: z.number().int().min(0).max(24),
    font: z.enum(FORM_FONTS),
    fontSize: z.number().int().min(13).max(18),
    labels: z.enum(LABEL_POSITIONS),
    button: z.enum(BUTTON_POSITIONS),
    border: z.boolean(),
    background: color,
    text: color,
    fieldBackground: color,
    fieldBorder: color,
  })
  .superRefine((design, ctx) => {
    for (const path of ['background', 'fieldBackground'] as const) {
      if (contrast(design.text, design[path]) < MIN_CONTRAST) {
        ctx.addIssue({ code: 'custom', path: [path], message: 'Text is not readable on it' });
      }
    }
  });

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
  // These two share a row in a new form.
  width: type === 'email' || type === 'phone' ? 'half' : 'full',
  placeholder: empty(),
});

export const DEFAULT_FORM_FIELDS: FormField[] = (
  ['locationId', 'preferredDate', 'interest', 'name', 'email', 'phone'] as const
).map(builtInField);

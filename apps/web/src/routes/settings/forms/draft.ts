import {
  builtInField,
  codeBytes,
  conditionValues,
  contrast,
  DEFAULT_ACCENT,
  DEFAULT_DESIGN,
  DEFAULT_WISH_DAYS,
  DEFAULT_WISH_TIMES,
  hasOptions,
  isAccentColor,
  isBuiltIn,
  isConditionSource,
  isHexColor,
  isHidden,
  isHttpsUrl,
  isLocked,
  isParamName,
  MAX_CODE_BYTES,
  MAX_FORM_FIELDS,
  MIN_CONTRAST,
  normalizeOrigin,
  visibleFields,
  type AnswerValue,
  type FormBody,
  type FormDesign,
  type FormField,
  type FormFieldType,
  type FormTexts,
  type FormMail,
  type FormThanks,
  type LocalText,
} from '@showflow/shared';

import type { PreviewData, WidgetForm } from '../../../api/types';

/** What the editor changes. Domains stay the typed text until they are saved. */
export interface Draft {
  name: string;
  active: boolean;
  origins: string;
  privacyPolicyUrl: string;
  fields: FormField[];
  texts: FormTexts;
  accentColor: string;
  design: FormDesign;
  thanks: FormThanks;
  mail: FormMail;
  /** Extra recipients. Null until loaded; saved with a request of their own. */
  recipients: string[] | null;
  /** Code of a custom form. Null until loaded, and for standard forms; saved on its own, too. */
  code: string | null;
}

const lines = (value: string) =>
  value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

export const toDraft = (form: WidgetForm): Draft => ({
  name: form.name,
  active: form.active,
  origins: form.allowedOrigins.join('\n'),
  privacyPolicyUrl: form.privacyPolicyUrl,
  fields: form.fields,
  texts: form.texts,
  accentColor: form.accentColor,
  design: form.design,
  thanks: form.thanks,
  mail: form.mail,
  recipients: null,
  code: null,
});

/** Options without the rows that were left empty. */
const filledOptions = (field: FormField) =>
  field.options
    .map(({ de, en }) => ({ de: de.trim(), en: en.trim() }))
    .filter(({ de, en }) => de || en);

/** Pasted text can contain tabs and line breaks, which the API refuses in a subject. */
const oneLine = ({ de, en }: LocalText): LocalText => ({
  de: de.replace(/\p{Cc}+/gu, ' '),
  en: en.replace(/\p{Cc}+/gu, ' '),
});

export const toBody = ({ origins, recipients: _, code: _code, ...draft }: Draft): FormBody => ({
  ...draft,
  name: draft.name.trim(),
  privacyPolicyUrl: draft.privacyPolicyUrl.trim(),
  allowedOrigins: lines(origins),
  thanks: { ...draft.thanks, redirectUrl: draft.thanks.redirectUrl.trim() },
  mail: { ...draft.mail, subject: oneLine(draft.mail.subject) },
  fields: draft.fields.map((field) => ({
    ...field,
    options: filledOptions(field),
    ...(field.showIf && {
      showIf: { ...field.showIf, values: field.showIf.values.map((v) => v.trim()) },
    }),
  })),
});

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Only what was changed here: a tab that is open for long must not undo others' changes. */
export function changedBody(draft: Draft, saved: Draft): Partial<FormBody> {
  const before = toBody(saved);
  return Object.fromEntries(
    Object.entries(toBody(draft)).filter(([key, value]) => !same(value, before[key as never])),
  );
}

/** The saved form, plus what was typed while the request with `sent` was running. */
export const rebase = (current: Draft, sent: Draft, saved: Draft): Draft => ({
  ...saved,
  ...Object.fromEntries(
    Object.entries(current).filter(([key, value]) => !same(value, sent[key as never])),
  ),
});

const newId = () =>
  `f_${Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => (b % 36).toString(36)).join('')}`;

const newField = (type: FormFieldType): FormField =>
  isBuiltIn(type)
    ? builtInField(type as Parameters<typeof builtInField>[0])
    : {
        id: newId(),
        type,
        label: { de: '', en: '' },
        help: { de: '', en: '' },
        required: false,
        options: hasOptions(type) ? [{ de: '', en: '' }] : [],
        width: 'full',
        placeholder: { de: '', en: '' },
        ...(isHidden(type) ? { param: '', defaultValue: '' } : {}),
      };

export const canAdd = (fields: FormField[], type: FormFieldType) =>
  fields.length < MAX_FORM_FIELDS && !(isBuiltIn(type) && fields.some((f) => f.type === type));

export function addField(fields: FormField[], type: FormFieldType, index: number): FormField[] {
  return canAdd(fields, type) ? fields.toSpliced(index, 0, newField(type)) : fields;
}

export function removeField(fields: FormField[], id: string): FormField[] {
  const field = fields.find((f) => f.id === id);
  if (!field || isLocked(field.type)) return fields;
  return fields
    .filter((f) => f !== field)
    .map((f) => (f.showIf?.fieldId === id ? { ...f, showIf: null } : f));
}

export function moveField(fields: FormField[], id: string, to: number): FormField[] {
  const field = fields.find((f) => f.id === id);
  if (!field) return fields;
  const index = Math.min(Math.max(to, 0), fields.length - 1);
  return fields.filter((f) => f !== field).toSpliced(index, 0, field);
}

/**
 * The answers a condition asks for, after the options of its source changed. Options have no
 * id, so a renamed one is found by its place in the list. While it is being typed it can equal
 * another option; then the condition keeps the last text of its own until they differ again.
 */
function followOptions(values: string[], before: string[], after: string[]): string[] {
  if (after.length < before.length) return values.filter((v) => after.includes(v));
  const changed = before.flatMap((v, i) => (v === after[i] ? [] : [i]));
  if (after.length > before.length || changed.length !== 1) return values;
  const index = changed[0]!;
  const others = after.toSpliced(index, 1);
  const to = after[index]!;
  if (others.includes(to)) return values;
  const from = others.includes(before[index]!)
    ? values.find((v) => !before.includes(v))
    : before[index];
  return values.map((v) => (v === from ? to : v));
}

export function patchField(
  fields: FormField[],
  id: string,
  patch: Partial<FormField>,
): FormField[] {
  const { options } = patch;
  const before = fields.find((f) => f.id === id)?.options.map((o) => o.de) ?? [];
  return fields.map((f) => {
    if (f.id === id) return { ...f, ...patch };
    if (!options || f.showIf?.fieldId !== id) return f;
    const values = followOptions(
      f.showIf.values,
      before,
      options.map((o) => o.de),
    );
    return { ...f, showIf: { ...f.showIf, values } };
  });
}

/** Earlier fields whose answer can decide whether this one is shown. */
export const conditionSources = (fields: FormField[], id: string): FormField[] =>
  fields
    .slice(
      0,
      fields.findIndex((f) => f.id === id),
    )
    .filter((f) => isConditionSource(f.type));

function conditionError({ id, showIf }: FormField, fields: FormField[]): string | undefined {
  if (!showIf) return undefined;
  const source = conditionSources(fields, id).find((f) => f.id === showIf.fieldId);
  if (!source) return 'forms.errors.condition';
  // As they are saved: an option that was emptied is gone.
  const known = conditionValues({ ...source, options: filledOptions(source) });
  return showIf.values.length > 0 && showIf.values.every((v) => known.includes(v.trim()))
    ? undefined
    : 'forms.errors.conditionValues';
}

export const isHttpUrl = (value: string) => {
  try {
    return ['https:', 'http:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

export const invalidOrigin = (origins: string) =>
  lines(origins).find((line) => normalizeOrigin(line) === null);

export const urlError = (url: string) =>
  !url.trim() ? 'validation.required' : isHttpUrl(url.trim()) ? undefined : 'forms.invalidUrl';

function fieldError(field: FormField, fields: FormField[]): string | undefined {
  if (!isBuiltIn(field.type) && !field.label.de.trim()) return 'forms.errors.label';
  if (isHidden(field.type)) {
    if (!isParamName(field.param ?? '')) return 'forms.errors.param';
    return fields.some((f) => f !== field && f.param === field.param)
      ? 'forms.errors.paramDiffers'
      : undefined;
  }
  if (!hasOptions(field.type)) return undefined;
  const values = filledOptions(field).map((o) => o.de);
  if (values.length === 0 || values.includes('')) return 'forms.errors.options';
  return new Set(values).size === values.length ? undefined : 'forms.errors.optionsDiffer';
}

const DESIGN_COLORS = ['background', 'text', 'fieldBackground', 'fieldBorder'] as const;

const designErrors = (design: FormDesign): [string, string | undefined][] =>
  DESIGN_COLORS.map((key) => {
    const needsContrast = key === 'background' || key === 'fieldBackground';
    if (!isHexColor(design[key])) return [`design.${key}`, 'forms.errors.colorValue'];
    return [
      `design.${key}`,
      needsContrast && isHexColor(design.text) && contrast(design.text, design[key]) < MIN_CONTRAST
        ? 'forms.errors.contrast'
        : undefined,
    ];
  });

/** What the widget needs to show the draft, even one that cannot be saved yet. */
export function previewConfig(draft: Draft, data: PreviewData, sampleBranch: string) {
  const { fields, texts, accentColor, design, thanks, privacyPolicyUrl } = toBody(draft);
  const colors = DESIGN_COLORS.map((key) => [
    key,
    isHexColor(design[key]) ? design[key] : DEFAULT_DESIGN[key],
  ]);
  return {
    ...data,
    token: '',
    locations:
      data.locations.length > 0
        ? data.locations
        : [
            {
              id: 'sample',
              name: sampleBranch,
              city: '',
              wishDays: DEFAULT_WISH_DAYS,
              wishTimes: DEFAULT_WISH_TIMES,
            },
          ],
    fields,
    texts,
    thanks,
    accentColor: isAccentColor(accentColor) ? accentColor : DEFAULT_ACCENT,
    design: { ...design, ...Object.fromEntries(colors) } as FormDesign,
    privacyPolicyUrl: isHttpUrl(privacyPolicyUrl) ? privacyPolicyUrl : '#',
    ...(draft.code !== null && { code: draft.code }),
  };
}

/** An invented request for the thank-you page, with an answer to every question that is shown. */
export function sampleRequest(config: ReturnType<typeof previewConfig>, sampleText: string) {
  const { fields, locations, dateRange, timeWindows } = config;
  const answer = ({ type, options }: FormField): AnswerValue | undefined => {
    switch (type) {
      case 'text':
      case 'textarea':
        return sampleText;
      case 'number':
        return 3;
      case 'date':
        return dateRange.min;
      case 'select':
        return options[0]?.de;
      case 'multiselect':
        return options.slice(0, 2).map((o) => o.de);
      case 'checkbox':
        return true;
      default:
        return undefined;
    }
  };
  const interest = fields.find((f) => f.type === 'interest')?.options[0]?.de ?? null;
  const answers = fields.flatMap((field): [string, AnswerValue][] => {
    const value = answer(field);
    return value === undefined ? [] : [[field.id, value]];
  });
  const shown = visibleFields(fields, { ...Object.fromEntries(answers), interest });
  const showsDate = shown.has('preferredDate');
  return {
    locationId: locations[0]!.id,
    name: 'Anna Schmidt',
    preferredDate: showsDate ? dateRange.min : null,
    timeWindow: showsDate ? (timeWindows[0] ?? null) : null,
    interest: shown.has('interest') ? interest : null,
    answers: Object.fromEntries(answers.filter(([id]) => shown.has(id))),
  };
}

/** Messages (i18n keys) by field id or setting, in the order they appear on the page. */
export function draftErrors(draft: Draft): Map<string, string> {
  const all: [string, string | undefined][] = [
    ...draft.fields.map((f): [string, string | undefined] => [
      f.id,
      fieldError(f, draft.fields) ?? conditionError(f, draft.fields),
    ]),
    ['code', codeBytes(draft.code ?? '') > MAX_CODE_BYTES ? 'forms.code.tooLong' : undefined],
    ['accentColor', isAccentColor(draft.accentColor) ? undefined : 'forms.errors.color'],
    ...designErrors(draft.design),
    [
      'thanks.redirectUrl',
      !draft.thanks.redirectUrl.trim() || isHttpsUrl(draft.thanks.redirectUrl.trim())
        ? undefined
        : 'forms.invalidUrl',
    ],
    ['name', draft.name.trim() ? undefined : 'validation.required'],
    ['origins', invalidOrigin(draft.origins) === undefined ? undefined : 'forms.invalidDomain'],
    ['privacyPolicyUrl', urlError(draft.privacyPolicyUrl)],
  ];
  return new Map(all.filter((entry): entry is [string, string] => entry[1] !== undefined));
}

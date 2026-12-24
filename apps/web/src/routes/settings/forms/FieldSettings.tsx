import {
  ATTRIBUTION_PARAMS,
  FIELD_WIDTHS,
  hasOptions,
  hasPlaceholder,
  isContent,
  isHidden,
  isLocked,
  MAX_FIELD_OPTIONS,
  MAX_HIDDEN_VALUE,
  STANDARD_TEXTS,
  type FieldWidth,
  type FormField,
  type FormTexts,
  type LocalText,
} from '@showflow/shared';
import { IconArrowUp, IconPlus, IconTrash } from '@tabler/icons-react';
import {
  Alert,
  Button,
  Checkbox,
  Field,
  Fieldset,
  FormStack,
  IconButton,
  Input,
  Select,
  Textarea,
} from '@showflow/ui';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import styles from './editor.module.css';
import { standardLabel } from './fieldTypes';

const EMPTY: LocalText = { de: '', en: '' };
const LOCALES = ['de', 'en'] as const;

/** One text in both languages. An empty English text falls back to the German one. */
export function LocalInput({
  label,
  value,
  standard = EMPTY,
  maxLength,
  long,
  required,
  error,
  autoFocus,
  onChange,
}: {
  label: string;
  value: LocalText;
  /** Used by the widget while the text is empty. */
  standard?: LocalText;
  maxLength: number;
  long?: boolean;
  required?: boolean;
  error?: string;
  autoFocus?: boolean;
  onChange: (value: LocalText) => void;
}) {
  const { t } = useTranslation();
  return LOCALES.map((locale) => {
    const main = locale === 'de';
    const props = {
      value: value[locale],
      placeholder: main ? standard.de : value.de || standard.en,
      maxLength,
      lang: locale,
      'data-autofocus': (main && autoFocus) || undefined,
      onChange: (e: { target: { value: string } }) =>
        onChange({ ...value, [locale]: e.target.value }),
    };
    return (
      <Field
        key={locale}
        label={`${label} (${t(`forms.editor.languages.${locale}`)})`}
        required={main && required}
        error={main ? error : undefined}
      >
        {long ? <Textarea rows={3} {...props} /> : <Input {...props} />}
      </Field>
    );
  });
}

function Options({
  options,
  error,
  onChange,
}: {
  options: LocalText[];
  error?: string;
  onChange: (options: LocalText[]) => void;
}) {
  const { t } = useTranslation();
  const list = useRef<HTMLDivElement>(null);
  const added = useRef(false);
  useEffect(() => {
    if (!added.current) return;
    added.current = false;
    list.current?.querySelector<HTMLInputElement>('[data-option]:last-of-type input')?.focus();
  }, [options.length]);

  return (
    <Fieldset legend={t('forms.editor.options')} error={error}>
      <div ref={list} className={styles.options}>
        {options.map((option, i) => (
          <div key={i} data-option className={styles.option}>
            {LOCALES.map((locale) => (
              <Input
                key={locale}
                value={option[locale]}
                lang={locale}
                maxLength={60}
                placeholder={t(`forms.editor.languages.${locale}`)}
                aria-label={t('forms.editor.option', {
                  number: i + 1,
                  language: t(`forms.editor.languages.${locale}`),
                })}
                onChange={(e) => onChange(options.with(i, { ...option, [locale]: e.target.value }))}
              />
            ))}
            <IconButton
              size="sm"
              icon={<IconArrowUp size={14} />}
              label={t('forms.editor.optionUp', { number: i + 1 })}
              disabled={i === 0}
              onClick={() => onChange(options.toSpliced(i - 1, 2, option, options[i - 1]!))}
            />
            <IconButton
              size="sm"
              icon={<IconTrash size={14} />}
              label={t('forms.editor.removeOption', { number: i + 1 })}
              onClick={() => onChange(options.toSpliced(i, 1))}
            />
          </div>
        ))}
      </div>
      <div>
        <Button
          size="sm"
          icon={<IconPlus size={14} />}
          disabled={options.length >= MAX_FIELD_OPTIONS}
          onClick={() => {
            added.current = true;
            onChange([...options, EMPTY]);
          }}
        >
          {t('forms.editor.addOption')}
        </Button>
      </div>
    </Fieldset>
  );
}

const CAPTURED: readonly string[] = Object.values(ATTRIBUTION_PARAMS);

/** Where a hidden field gets its value from. */
function HiddenSettings({
  field: { param = '', defaultValue = '' },
  error,
  onChange,
}: {
  field: FormField;
  error?: string;
  onChange: (patch: Partial<FormField>) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <Field
        label={t('forms.editor.param')}
        hint={t('forms.editor.paramHint', { param: param || 'campaign_id' })}
        required
        error={error}
      >
        <Input
          value={param}
          maxLength={60}
          spellCheck={false}
          autoCapitalize="none"
          onChange={(e) => onChange({ param: e.target.value.trim() })}
        />
      </Field>
      {CAPTURED.includes(param) && (
        <Alert tone="info">{t('forms.editor.paramCaptured', { param })}</Alert>
      )}
      <Field label={t('forms.editor.defaultValue')} hint={t('forms.editor.defaultValueHint')}>
        <Input
          value={defaultValue}
          maxLength={MAX_HIDDEN_VALUE}
          onChange={(e) => onChange({ defaultValue: e.target.value })}
        />
      </Field>
      <p className={styles.hint}>{t('forms.editor.hiddenPrivacy')}</p>
    </>
  );
}

export function FieldSettings({
  field,
  error,
  isNew,
  onChange,
}: {
  field: FormField;
  /** i18n key */
  error?: string;
  /** Just added: the label is the next thing to type. */
  isNew: boolean;
  onChange: (patch: Partial<FormField>) => void;
}) {
  const { t } = useTranslation();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isNew) root.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, [isNew]);

  const standard = standardLabel(field.type);
  const paragraph = field.type === 'paragraph';
  const labelError = error === 'forms.errors.label';
  const hidden = isHidden(field.type);
  return (
    <div ref={root}>
      <FormStack>
        <p className={styles.hint}>
          {t(`forms.types.${field.type}`)}
          {isLocked(field.type) && ` · ${t('forms.editor.locked')}`}
        </p>
        <LocalInput
          label={t(isContent(field.type) ? 'forms.editor.text' : 'forms.editor.label')}
          value={field.label}
          standard={standard}
          maxLength={paragraph ? 1000 : 200}
          long={paragraph}
          required={!standard.de}
          error={labelError ? t(error) : undefined}
          autoFocus={isNew}
          onChange={(label) => onChange({ label })}
        />
        {hidden && (
          <HiddenSettings
            field={field}
            error={error && !labelError ? t(error) : undefined}
            onChange={onChange}
          />
        )}
        {!isContent(field.type) && !hidden && (
          <>
            <LocalInput
              label={t('forms.editor.help')}
              value={field.help}
              maxLength={300}
              onChange={(help) => onChange({ help })}
            />
            {hasPlaceholder(field.type) && (
              <LocalInput
                label={t('forms.editor.placeholder')}
                value={field.placeholder}
                maxLength={100}
                onChange={(placeholder) => onChange({ placeholder })}
              />
            )}
            <Checkbox
              label={t('forms.editor.required')}
              checked={field.required}
              disabled={isLocked(field.type)}
              onChange={(e) => onChange({ required: e.target.checked })}
            />
          </>
        )}
        {hasOptions(field.type) && (
          <Options
            options={field.options}
            error={error && !labelError ? t(error) : undefined}
            onChange={(options) => onChange({ options })}
          />
        )}
        {!hidden && (
          <Field label={t('forms.editor.width')} hint={t('forms.editor.widthHint')}>
            <Select
              value={field.width}
              options={FIELD_WIDTHS.map((value) => ({
                value,
                label: t(`forms.editor.widths.${value}`),
              }))}
              onChange={(e) => onChange({ width: e.target.value as FieldWidth })}
            />
          </Field>
        )}
      </FormStack>
    </div>
  );
}

const FORM_TEXTS = [
  { key: 'title', standard: 'title', maxLength: 120 },
  { key: 'intro', standard: 'intro', maxLength: 500, long: true },
  { key: 'button', standard: 'submit', maxLength: 40 },
] as const;

/** Texts of the form itself. */
export function FormTextSettings({
  texts,
  onChange,
}: {
  texts: FormTexts;
  onChange: (key: keyof FormTexts, value: LocalText) => void;
}) {
  const { t } = useTranslation();
  return (
    <FormStack>
      <p className={styles.hint}>{t('forms.editor.textsHint')}</p>
      {FORM_TEXTS.map(({ key, standard, maxLength, ...rest }) => (
        <LocalInput
          key={key}
          label={t(`forms.editor.texts.${key}`)}
          value={texts[key]}
          standard={{ de: STANDARD_TEXTS.de[standard], en: STANDARD_TEXTS.en[standard] }}
          maxLength={maxLength}
          long={'long' in rest}
          onChange={(value) => onChange(key, value)}
        />
      ))}
    </FormStack>
  );
}

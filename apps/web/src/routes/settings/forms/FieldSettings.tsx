import {
  hasOptions,
  isContent,
  isLocked,
  MAX_FIELD_OPTIONS,
  STANDARD_TEXTS,
  type FormField,
  type FormTexts,
  type LocalText,
} from '@showflow/shared';
import { IconArrowUp, IconPlus, IconTrash } from '@tabler/icons-react';
import {
  Button,
  Checkbox,
  Field,
  Fieldset,
  FormStack,
  IconButton,
  Input,
  Textarea,
} from '@showflow/ui';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';

import styles from './editor.module.css';
import { standardLabel } from './fieldTypes';

const EMPTY: LocalText = { de: '', en: '' };
const LOCALES = ['de', 'en'] as const;

/** One text in both languages. An empty English text falls back to the German one. */
function LocalInput({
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
        {!isContent(field.type) && (
          <>
            <LocalInput
              label={t('forms.editor.help')}
              value={field.help}
              maxLength={300}
              onChange={(help) => onChange({ help })}
            />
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
      </FormStack>
    </div>
  );
}

const FORM_TEXTS = [
  { key: 'title', standard: 'title', maxLength: 120 },
  { key: 'intro', standard: 'intro', maxLength: 500, long: true },
  { key: 'button', standard: 'submit', maxLength: 40 },
  { key: 'thanksTitle', standard: 'successTitle', maxLength: 120 },
  { key: 'thanksText', standard: 'successText', maxLength: 500, long: true },
] as const;

/** Texts and color of the form itself. */
export function FormTextSettings({
  texts,
  accentColor,
  colorError,
  onTexts,
  onColor,
}: {
  texts: FormTexts;
  accentColor: string;
  colorError?: string;
  onTexts: (texts: FormTexts) => void;
  onColor: (color: string) => void;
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
          onChange={(value) => onTexts({ ...texts, [key]: value })}
        />
      ))}
      <div className={styles.color}>
        <Field
          label={t('forms.editor.color')}
          hint={t('forms.editor.colorHint')}
          error={colorError}
        >
          <Input
            value={accentColor}
            maxLength={7}
            spellCheck={false}
            onChange={(e) => onColor(e.target.value.trim())}
          />
        </Field>
        <input
          type="color"
          className={styles.swatch}
          aria-label={t('forms.editor.pickColor')}
          value={/^#[0-9a-f]{6}$/i.test(accentColor) ? accentColor : '#000000'}
          onChange={(e) => onColor(e.target.value)}
        />
      </div>
    </FormStack>
  );
}

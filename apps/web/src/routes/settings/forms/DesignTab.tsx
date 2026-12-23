import {
  BUTTON_POSITIONS,
  DEFAULT_ACCENT,
  DEFAULT_DESIGN,
  FIELD_SIZES,
  FORM_FONTS,
  FORM_SPACINGS,
  FORM_WIDTH,
  isHexColor,
  LABEL_POSITIONS,
  type FormDesign,
} from '@showflow/shared';
import { Button, Checkbox, Field, FormStack, Input, Select } from '@showflow/ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';

import type { Draft } from './draft';
import styles from './editor.module.css';
import { THEMES } from './themes';

const SELECTS = {
  fieldSize: FIELD_SIZES,
  spacing: FORM_SPACINGS,
  labels: LABEL_POSITIONS,
  button: BUTTON_POSITIONS,
  font: FORM_FONTS,
} as const;
const SLIDERS = {
  width: { ...FORM_WIDTH, step: 20 },
  radius: { min: 0, max: 24, step: 1 },
  fontSize: { min: 13, max: 18, step: 1 },
} as const;
const COLORS = ['background', 'text', 'fieldBackground', 'fieldBorder'] as const;

function ColorInput({
  label,
  hint,
  value,
  error,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className={styles.color}>
      <Field label={label} hint={hint} error={error}>
        <Input
          value={value}
          maxLength={7}
          spellCheck={false}
          onChange={(e) => onChange(e.target.value.trim())}
        />
      </Field>
      <input
        type="color"
        className={styles.swatch}
        aria-label={t('forms.design.pick', { name: label })}
        value={isHexColor(value) ? value : '#000000'}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function Slider({
  label,
  value,
  onChange,
  ...range
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  const id = useId();
  return (
    <div className={styles.slider}>
      <label htmlFor={id}>{label}</label>
      <span aria-hidden>{value} px</span>
      <input
        id={id}
        type="range"
        value={value}
        aria-valuetext={`${value} px`}
        onChange={(e) => onChange(Number(e.target.value))}
        {...range}
      />
    </div>
  );
}

/** Settings for the look of the form. */
export function DesignSettings({
  draft,
  errors,
  onChange,
}: {
  draft: Draft;
  errors: Map<string, string>;
  /** The key joins changes of one setting to one undo step. */
  onChange: (patch: Partial<Draft>, key: string | null) => void;
}) {
  const { t } = useTranslation();
  const { design, accentColor } = draft;
  const set = (patch: Partial<FormDesign>) =>
    onChange({ design: { ...design, ...patch } }, `design.${Object.keys(patch)[0]}`);
  const error = (key: string) => (errors.has(key) ? t(errors.get(key)!) : undefined);

  const slider = (key: keyof typeof SLIDERS) => (
    <Slider
      label={t(`forms.design.${key}`)}
      value={design[key]}
      {...SLIDERS[key]}
      onChange={(value) => set({ [key]: value })}
    />
  );
  const select = (key: keyof typeof SELECTS) => (
    <Field label={t(`forms.design.${key}`)}>
      <Select
        value={design[key]}
        options={SELECTS[key].map((value) => ({
          value,
          label: t(`forms.design.options.${key}.${value}`),
        }))}
        onChange={(e) => set({ [key]: e.target.value })}
      />
    </Field>
  );

  return (
    <FormStack>
      <div role="group" aria-label={t('forms.design.themes')} className={styles.themes}>
        {THEMES.map((theme) => (
          <button
            key={theme.id}
            type="button"
            className={styles.theme}
            onClick={() =>
              // The width belongs to the website, not to the theme.
              onChange(
                {
                  accentColor: theme.accentColor,
                  design: { ...theme.design, width: design.width },
                },
                null,
              )
            }
          >
            <span
              className={styles.themeSample}
              style={{ background: theme.design.background, color: theme.design.text }}
              aria-hidden
            >
              Aa
              <span style={{ background: theme.accentColor }} />
            </span>
            {t(`forms.design.themeNames.${theme.id}`)}
          </button>
        ))}
      </div>

      <h3 className={styles.columnTitle}>{t('forms.design.colors')}</h3>
      <ColorInput
        label={t('forms.design.accent')}
        hint={t('forms.design.accentHint')}
        value={accentColor}
        error={error('accentColor')}
        onChange={(value) => onChange({ accentColor: value }, 'accentColor')}
      />
      {COLORS.map((key) => (
        <ColorInput
          key={key}
          label={t(`forms.design.${key}`)}
          value={design[key]}
          error={error(`design.${key}`)}
          onChange={(value) => set({ [key]: value })}
        />
      ))}

      <h3 className={styles.columnTitle}>{t('forms.design.layout')}</h3>
      {slider('width')}
      {select('spacing')}
      {select('labels')}
      {select('button')}
      <Checkbox
        label={t('forms.design.border')}
        checked={design.border}
        onChange={(e) => set({ border: e.target.checked })}
      />

      <h3 className={styles.columnTitle}>{t('forms.design.fields')}</h3>
      {select('fieldSize')}
      {slider('radius')}

      <h3 className={styles.columnTitle}>{t('forms.design.type')}</h3>
      {select('font')}
      {slider('fontSize')}

      <div>
        <Button
          onClick={() => onChange({ accentColor: DEFAULT_ACCENT, design: DEFAULT_DESIGN }, null)}
        >
          {t('forms.design.reset')}
        </Button>
      </div>
    </FormStack>
  );
}

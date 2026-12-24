import { STANDARD_TEXTS, type FormTexts, type FormThanks, type LocalText } from '@showflow/shared';
import { Checkbox, Field, FormStack, Input } from '@showflow/ui';
import { useTranslation } from 'react-i18next';

import type { Draft } from './draft';
import styles from './editor.module.css';
import { LocalInput } from './FieldSettings';

const standard = (key: 'successTitle' | 'successText' | 'responseTime'): LocalText => ({
  de: STANDARD_TEXTS.de[key],
  en: STANDARD_TEXTS.en[key],
});

/** Settings for what visitors see after sending. */
export function ThanksSettings({
  draft,
  errors,
  onChange,
}: {
  draft: Draft;
  errors: Map<string, string>;
  /** The key joins changes of one setting to one undo step. */
  onChange: (patch: Partial<Draft>, key: string) => void;
}) {
  const { t } = useTranslation();
  const { texts, thanks } = draft;
  const setText = (key: keyof FormTexts, value: LocalText) =>
    onChange({ texts: { ...texts, [key]: value } }, `texts.${key}`);
  const set = (patch: Partial<FormThanks>) =>
    onChange({ thanks: { ...thanks, ...patch } }, `thanks.${Object.keys(patch)[0]}`);
  const urlError = errors.get('thanks.redirectUrl');

  return (
    <FormStack>
      <p className={styles.hint}>{t('forms.editor.textsHint')}</p>
      <LocalInput
        label={t('forms.thanks.title')}
        value={texts.thanksTitle}
        standard={standard('successTitle')}
        maxLength={120}
        onChange={(value) => setText('thanksTitle', value)}
      />
      <LocalInput
        label={t('forms.thanks.text')}
        value={texts.thanksText}
        standard={standard('successText')}
        maxLength={500}
        long
        onChange={(value) => setText('thanksText', value)}
      />
      <p className={styles.hint}>{t('forms.thanks.placeholders')}</p>
      <LocalInput
        label={t('forms.thanks.responseTime')}
        value={thanks.responseTime}
        standard={standard('responseTime')}
        maxLength={60}
        onChange={(responseTime) => set({ responseTime })}
      />
      <p className={styles.hint}>{t('forms.thanks.responseTimeHint')}</p>
      <Checkbox
        label={t('forms.thanks.showSummary')}
        checked={thanks.showSummary}
        onChange={(e) => set({ showSummary: e.target.checked })}
      />
      <p className={styles.hint}>{t('forms.thanks.showSummaryHint')}</p>
      <Field
        label={t('forms.thanks.redirectUrl')}
        hint={t('forms.thanks.redirectUrlHint')}
        error={urlError && t(urlError)}
      >
        <Input
          type="url"
          value={thanks.redirectUrl}
          maxLength={2000}
          placeholder="https://"
          onChange={(e) => set({ redirectUrl: e.target.value })}
        />
      </Field>
    </FormStack>
  );
}

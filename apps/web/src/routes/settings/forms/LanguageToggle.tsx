import type { Locale } from '@showflow/shared';
import { useTranslation } from 'react-i18next';

import { Toggle } from './Toggle';

/** Language of the shown form, not of the app. */
export function LanguageToggle({
  value,
  onChange,
}: {
  value: Locale;
  onChange: (locale: Locale) => void;
}) {
  const { t } = useTranslation();
  return (
    <Toggle
      label={t('forms.editor.previewLanguage')}
      value={value}
      options={[
        { value: 'de', label: 'Deutsch', lang: 'de' },
        { value: 'en', label: 'English', lang: 'en' },
      ]}
      onChange={onChange}
    />
  );
}

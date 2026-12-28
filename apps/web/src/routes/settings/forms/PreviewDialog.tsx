import type { Locale } from '@showflow/shared';
import { Button, Dialog } from '@showflow/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { Draft } from './draft';
import styles from './editor.module.css';
import { LanguageToggle } from './LanguageToggle';
import { PreviewFrame } from './PreviewFrame';
import { Toggle } from './Toggle';

export const PHONE_WIDTH = 375;

/** The form as visitors will see it, to try out. */
export function PreviewDialog({
  draft,
  scriptUrl,
  locale,
  onLocale,
  onClose,
}: {
  draft: Draft;
  scriptUrl: string;
  locale: Locale;
  onLocale: (locale: Locale) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [device, setDevice] = useState<'desktop' | 'phone'>('desktop');
  const [round, setRound] = useState(0);
  return (
    <Dialog
      open
      size="large"
      onClose={onClose}
      title={t('forms.editor.preview')}
      description={t('forms.editor.previewHint')}
      footer={
        <>
          <Button onClick={() => setRound((n) => n + 1)}>{t('forms.editor.restart')}</Button>
          <Button variant="primary" onClick={onClose}>
            {t('common.close')}
          </Button>
        </>
      }
    >
      <div className={styles.previewBar}>
        <Toggle
          label={t('forms.editor.device')}
          value={device}
          options={[
            { value: 'desktop', label: t('forms.editor.devices.desktop') },
            { value: 'phone', label: t('forms.editor.devices.phone') },
          ]}
          onChange={setDevice}
        />
        <LanguageToggle value={locale} onChange={onLocale} />
      </div>
      <div className={styles.previewArea}>
        <PreviewFrame
          key={round}
          draft={draft}
          scriptUrl={scriptUrl}
          locale={locale}
          width={device === 'phone' ? PHONE_WIDTH : undefined}
        />
      </div>
    </Dialog>
  );
}

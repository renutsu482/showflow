import { codeIssues, type Locale } from '@showflow/shared';
import { IconCircleCheck, IconCircleDashed, IconCode } from '@tabler/icons-react';
import { Alert, Button, Field, Textarea } from '@showflow/ui';
import type { UseQueryResult } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { QueryState } from '../../../components/QueryState';
import type { Draft } from './draft';
import styles from './editor.module.css';
import example from './exampleForm.html?raw';
import { LanguageToggle } from './LanguageToggle';
import { PreviewFrame } from './PreviewFrame';
import { PHONE_WIDTH } from './PreviewDialog';
import { Toggle } from './Toggle';

const PREVIEW_DELAY_MS = 500;

/** The business's own code next to what it draws. */
export function CodeTab({
  query,
  allowed,
  draft,
  error,
  scriptUrl,
  locale,
  onLocale,
  onChange,
}: {
  query: UseQueryResult<string>;
  /** The code sees everything visitors type, so not every role may read or change it. */
  allowed: boolean;
  draft: Draft;
  /** i18n key */
  error?: string;
  scriptUrl: string;
  locale: Locale;
  onLocale: (locale: Locale) => void;
  onChange: (patch: Partial<Draft>, key?: string) => void;
}) {
  const { t } = useTranslation();
  if (!allowed) {
    return (
      <div className={styles.notice}>
        <Alert tone="info">{t('forms.code.noAccess')}</Alert>
      </div>
    );
  }
  return (
    <QueryState query={query}>
      {() =>
        draft.code !== null && (
          <CodeEditor
            code={draft.code}
            {...{ draft, error, scriptUrl, locale, onLocale, onChange }}
          />
        )
      }
    </QueryState>
  );
}

function CodeEditor({
  code,
  draft,
  error,
  scriptUrl,
  locale,
  onLocale,
  onChange,
}: Omit<Parameters<typeof CodeTab>[0], 'query' | 'allowed'> & { code: string }) {
  const { t } = useTranslation();
  const [device, setDevice] = useState<'desktop' | 'phone'>('desktop');
  const [replacing, setReplacing] = useState(false);
  /** The code whose sample request arrived. */
  const [sentCode, setSentCode] = useState<string | null>(null);

  // Half-typed code would run with every key.
  const [shown, setShown] = useState(draft);
  useEffect(() => {
    const timer = setTimeout(() => setShown(draft), PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft]);

  const issues = codeIssues(code);
  const checks = [
    { id: 'submit', done: !issues.includes('submit') },
    { id: 'consents', done: !issues.includes('consents') },
    { id: 'sample', done: sentCode === code },
  ] as const;
  const insert = () => {
    onChange({ code: example });
    setReplacing(false);
  };

  return (
    <div className={styles.codeColumns}>
      <div className={styles.codePane}>
        <Field label={t('forms.code.label')} hint={t('forms.code.hint')} error={error && t(error)}>
          <Textarea
            className={styles.codeArea}
            spellCheck={false}
            autoCapitalize="none"
            autoComplete="off"
            wrap="off"
            value={code}
            onChange={(e) => onChange({ code: e.target.value }, 'code')}
          />
        </Field>
        <div>
          <Button
            size="sm"
            icon={<IconCode size={14} />}
            onClick={() => (code.trim() ? setReplacing(true) : insert())}
          >
            {t('forms.code.insertExample')}
          </Button>
        </div>
        <ul className={styles.checks} aria-label={t('forms.code.checks')}>
          {checks.map(({ id, done }) => (
            <li key={id}>
              {done ? (
                <IconCircleCheck size={16} className={styles.checkDone} aria-hidden />
              ) : (
                <IconCircleDashed size={16} aria-hidden />
              )}
              <span>
                {t(`forms.code.check.${id}`)}
                <span className={styles.checkState}>
                  {' – '}
                  {t(done ? 'forms.code.done' : 'forms.code.missing')}
                </span>
              </span>
            </li>
          ))}
        </ul>
        <Alert tone="info">{t('forms.code.responsibility')}</Alert>
      </div>
      <section className={styles.canvas} aria-label={t('forms.editor.preview')}>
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
        <PreviewFrame
          draft={shown}
          scriptUrl={scriptUrl}
          locale={locale}
          width={device === 'phone' ? PHONE_WIDTH : undefined}
          onSent={() => setSentCode(shown.code)}
        />
      </section>
      <ConfirmDialog
        open={replacing}
        title={t('forms.code.replaceTitle')}
        description={t('forms.code.replaceDescription')}
        confirmLabel={t('forms.code.replace')}
        onCancel={() => setReplacing(false)}
        onConfirm={insert}
      />
    </div>
  );
}

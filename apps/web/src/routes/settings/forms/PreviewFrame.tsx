import { WIDGET_MESSAGE, type Locale } from '@showflow/shared';
import { Alert, Spinner } from '@showflow/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { usePreviewData } from '../../../api/hooks';
import { errorMessage } from '../../../components/errors';
import { previewConfig, type Draft } from './draft';
import styles from './editor.module.css';

/** The unsaved form in the real widget, which gets it by postMessage. */
export function PreviewFrame({
  draft,
  scriptUrl,
  locale,
  width,
}: {
  draft: Draft;
  scriptUrl: string;
  locale: Locale;
  /** Narrower than the design, e.g. a phone. */
  width?: number;
}) {
  const { t } = useTranslation();
  const query = usePreviewData(locale);
  const ref = useRef<HTMLIFrameElement>(null);
  /** Counts the loaded pages: each one has to get the form. */
  const [ready, setReady] = useState(0);
  const [height, setHeight] = useState(480);

  const url = useMemo(() => {
    const page = new URL('widget/preview/form', scriptUrl);
    page.searchParams.set('origin', location.origin);
    page.searchParams.set('lang', locale);
    return page;
  }, [scriptUrl, locale]);

  const sample = t('forms.editor.sampleBranch');
  const config = useMemo(
    () => query.data && previewConfig(draft, query.data, sample),
    [draft, query.data, sample],
  );

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== ref.current?.contentWindow || event.origin !== url.origin) return;
      const data = event.data as { type?: string; height?: unknown } | null;
      if (data?.type === WIDGET_MESSAGE.ready) setReady((n) => n + 1);
      if (data?.type === WIDGET_MESSAGE.resize && typeof data.height === 'number') {
        setHeight(Math.ceil(data.height));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [url]);

  const loaded = config !== undefined;
  useEffect(() => {
    if (ready === 0 || !config) return;
    ref.current?.contentWindow?.postMessage({ type: WIDGET_MESSAGE.preview, config }, url.origin);
  }, [ready, config, url]);

  if (query.isError) return <Alert tone="error">{errorMessage(t, query.error)}</Alert>;
  if (!loaded) return <Spinner size={18} label={t('common.loading')} />;
  return (
    <iframe
      ref={ref}
      src={url.toString()}
      title={t('forms.editor.previewFrame')}
      className={styles.previewFrame}
      style={{ height, maxWidth: Math.min(width ?? Infinity, draft.design.width) }}
    />
  );
}

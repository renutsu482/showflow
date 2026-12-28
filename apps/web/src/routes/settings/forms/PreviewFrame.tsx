import { WIDGET_MESSAGE, type Locale } from '@showflow/shared';
import { Alert, Spinner } from '@showflow/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { usePreviewData } from '../../../api/hooks';
import { errorMessage } from '../../../components/errors';
import { previewConfig, sampleRequest, type Draft } from './draft';
import styles from './editor.module.css';

/** The unsaved form in the real widget, which gets it by postMessage. */
export function PreviewFrame({
  draft,
  scriptUrl,
  locale,
  width,
  thanks = false,
  onSent,
}: {
  draft: Draft;
  scriptUrl: string;
  locale: Locale;
  /** Narrower than the design, e.g. a phone. */
  width?: number;
  /** Shows the thank-you page with an invented request instead of the form. */
  thanks?: boolean;
  /** A sample request was filled in and sent. Nothing is stored. */
  onSent?: () => void;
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
  const sampleText = t('forms.editor.sampleAnswer');
  const content = useMemo(() => {
    if (!query.data) return undefined;
    const config = previewConfig(draft, query.data, sample);
    return thanks ? { config, sent: sampleRequest(config, sampleText) } : { config };
  }, [draft, query.data, sample, sampleText, thanks]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== ref.current?.contentWindow || event.origin !== url.origin) return;
      const data = event.data as { type?: string; height?: unknown } | null;
      if (data?.type === WIDGET_MESSAGE.ready) setReady((n) => n + 1);
      if (data?.type === WIDGET_MESSAGE.resize && typeof data.height === 'number') {
        setHeight(Math.ceil(data.height));
      }
      if (data?.type === WIDGET_MESSAGE.submitted) onSent?.();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [url, onSent]);

  const loaded = content !== undefined;
  useEffect(() => {
    if (ready === 0 || !content) return;
    ref.current?.contentWindow?.postMessage(
      { type: WIDGET_MESSAGE.preview, ...content },
      url.origin,
    );
  }, [ready, content, url]);

  if (query.isError) return <Alert tone="error">{errorMessage(t, query.error)}</Alert>;
  if (!loaded) return <Spinner size={18} label={t('common.loading')} />;
  return (
    <iframe
      ref={ref}
      src={url.toString()}
      title={t('forms.editor.previewFrame')}
      className={styles.previewFrame}
      style={{
        height,
        // Own code decides itself how wide it is.
        maxWidth: draft.code === null ? Math.min(width ?? Infinity, draft.design.width) : width,
      }}
    />
  );
}

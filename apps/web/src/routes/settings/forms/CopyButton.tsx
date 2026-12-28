import { IconCopy } from '@tabler/icons-react';
import { Button } from '@showflow/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import settings from '../settings.module.css';

/** Copies a text and says whether that worked. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState<'done' | 'failed' | null>(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied('done');
    } catch {
      // No clipboard access (permission, or a page without https): say so.
      setCopied('failed');
    }
  };
  return (
    <div>
      <Button size="sm" icon={<IconCopy size={14} />} onClick={() => void copy()}>
        {label}
      </Button>
      <span role="status" className={settings.copied}>
        {copied && t(copied === 'done' ? 'forms.copied' : 'forms.copyFailed')}
      </span>
    </div>
  );
}

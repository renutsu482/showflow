import { useId, useState, type ReactNode } from 'react';
import { IconInfoCircle } from '@tabler/icons-react';

import styles from './InfoTip.module.css';
import { cx } from '../../lib/cx';

export interface InfoTipProps {
  /** Accessible name of the button, e.g. "Hinweis zur Abschlussquote". */
  label: string;
  children: ReactNode;
  align?: 'start' | 'end';
  className?: string;
}

/**
 * Small "i" button with an explanation. Shows on hover and keyboard focus; a click or tap
 * pins it, Escape or leaving the button closes it.
 */
export function InfoTip({ label, children, align = 'start', className }: InfoTipProps) {
  const id = useId();
  const [pinned, setPinned] = useState(false);
  return (
    <span className={cx(styles.root, className)}>
      <button
        type="button"
        className={styles.trigger}
        aria-label={label}
        aria-describedby={id}
        aria-expanded={pinned}
        onClick={() => setPinned((open) => !open)}
        onBlur={() => setPinned(false)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setPinned(false);
        }}
      >
        <IconInfoCircle size={14} aria-hidden />
      </button>
      <span
        id={id}
        role="tooltip"
        className={cx(styles.tip, align === 'end' && styles.end, pinned && styles.pinned)}
      >
        {children}
      </span>
    </span>
  );
}

import { useId, useState, type ReactNode } from 'react';
import { IconInfoCircle } from '@tabler/icons-react';

import styles from './InfoTip.module.css';
import { cx } from '../../lib/cx';

/** Matches max-width in InfoTip.module.css. */
const TIP_WIDTH = 280;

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
  const [flipped, setFlipped] = useState(false);
  // Next to the right edge the tip opens to the left instead of leaving the viewport.
  const place = (el: HTMLElement) =>
    setFlipped(el.getBoundingClientRect().left + TIP_WIDTH > window.innerWidth);
  return (
    <span className={cx(styles.root, className)} onPointerEnter={(e) => place(e.currentTarget)}>
      <button
        type="button"
        className={styles.trigger}
        onFocus={(e) => place(e.currentTarget)}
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
        className={cx(
          styles.tip,
          (align === 'end' || flipped) && styles.end,
          pinned && styles.pinned,
        )}
      >
        {children}
      </span>
    </span>
  );
}

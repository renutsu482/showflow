import type { ReactNode } from 'react';

import styles from './Toolbar.module.css';
import { cx } from '../../lib/cx';

export interface ToolbarProps {
  /** Filter and sort chips, left aligned. */
  children?: ReactNode;
  /** View options, right aligned. */
  end?: ReactNode;
  label?: string;
  className?: string;
}

/** 40px view toolbar below the page header. Grows when the filters wrap; scrolls sideways on phones. */
export function Toolbar({ children, end, label, className }: ToolbarProps) {
  return (
    <div className={cx(styles.toolbar, className)} role="toolbar" aria-label={label}>
      <div className={styles.start}>{children}</div>
      {end && <div className={styles.end}>{end}</div>}
    </div>
  );
}

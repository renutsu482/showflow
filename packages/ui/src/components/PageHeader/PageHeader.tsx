import type { ReactNode } from 'react';

import styles from './PageHeader.module.css';
import { cx } from '../../lib/cx';

export interface PageHeaderProps {
  title: ReactNode;
  icon?: ReactNode;
  /** Content before the title, e.g. the mobile menu button. */
  start?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

/** 44px header bar at the top of the content panel. */
export function PageHeader({ title, icon, start, actions, className }: PageHeaderProps) {
  return (
    <header className={cx(styles.header, className)}>
      {start}
      <h1 className={styles.title}>
        {icon && (
          <span className={styles.icon} aria-hidden>
            {icon}
          </span>
        )}
        <span className={styles.text}>{title}</span>
      </h1>
      {actions && <div className={styles.actions}>{actions}</div>}
    </header>
  );
}

import type { ReactNode } from 'react';

import styles from './Sidebar.module.css';
import { cx } from '../../lib/cx';

export interface SidebarProps {
  /** Workspace switcher and search. */
  header?: ReactNode;
  /** Signed-in user. */
  footer?: ReactNode;
  children: ReactNode;
  label: string;
  className?: string;
  /** Icons only, from 768px up. */
  collapsed?: boolean;
}

/**
 * App sidebar. Between 768px and 1023px it always collapses to icons; labels
 * stay available to screen readers. Below 768px the app shows it in a drawer.
 */
export function Sidebar({ header, footer, children, label, className, collapsed }: SidebarProps) {
  return (
    <aside className={cx(styles.sidebar, collapsed && styles.collapsed, className)}>
      {header && <div className={styles.header}>{header}</div>}
      <nav className={styles.nav} aria-label={label}>
        {children}
      </nav>
      {footer && <div className={styles.footer}>{footer}</div>}
    </aside>
  );
}

export function SidebarSection({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className={styles.section}>
      {title && <p className={styles.sectionTitle}>{title}</p>}
      <ul className={styles.list}>{children}</ul>
    </div>
  );
}

/** Class names for a sidebar entry rendered by the app's own link component. */
export function sidebarItemClass(active: boolean): string {
  return cx(styles.item, active && styles.active);
}

export interface SidebarItemContentProps {
  icon: ReactNode;
  label: ReactNode;
  /** Right-aligned extra, e.g. a keyboard hint or a count. */
  end?: ReactNode;
}

export function SidebarItemContent({ icon, label, end }: SidebarItemContentProps) {
  return (
    <>
      <span className={styles.itemIcon} aria-hidden>
        {icon}
      </span>
      <span className={styles.itemLabel}>{label}</span>
      {end && <span className={styles.itemEnd}>{end}</span>}
    </>
  );
}

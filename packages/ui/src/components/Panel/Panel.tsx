import type { HTMLAttributes, ReactNode } from 'react';

import styles from './Panel.module.css';
import { cx } from '../../lib/cx';

export interface PanelProps extends HTMLAttributes<HTMLElement> {
  as?: 'section' | 'div' | 'main' | 'article';
  padded?: boolean;
  children: ReactNode;
}

/** White surface with rounded corners and a 1px border. */
export function Panel({ as: Tag = 'section', padded, className, children, ...rest }: PanelProps) {
  return (
    <Tag className={cx(styles.panel, padded && styles.padded, className)} {...rest}>
      {children}
    </Tag>
  );
}

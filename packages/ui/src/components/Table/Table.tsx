import type {
  HTMLAttributes,
  KeyboardEvent,
  ReactNode,
  TdHTMLAttributes,
  ThHTMLAttributes,
} from 'react';

import styles from './Table.module.css';
import { cx } from '../../lib/cx';

export interface TableProps {
  children: ReactNode;
  /** Accessible name of the table. */
  label: string;
  /** Below this width the table scrolls sideways instead of squeezing columns. */
  minWidth?: number;
  className?: string;
}

export function Table({ children, label, minWidth = 640, className }: TableProps) {
  return (
    <div className={cx(styles.scroll, className)}>
      <table className={styles.table} aria-label={label} style={{ minWidth }}>
        {children}
      </table>
    </div>
  );
}

export function THead({ children }: { children: ReactNode }) {
  return <thead className={styles.head}>{children}</thead>;
}

export function TBody({ children }: { children: ReactNode }) {
  return <tbody>{children}</tbody>;
}

export interface TrProps extends HTMLAttributes<HTMLTableRowElement> {
  /** Makes the row open a record: clickable and reachable by keyboard. */
  onActivate?: () => void;
  selected?: boolean;
}

export function Tr({ onActivate, selected, className, children, ...rest }: TrProps) {
  const onKeyDown = (event: KeyboardEvent<HTMLTableRowElement>) => {
    if (!onActivate || event.target !== event.currentTarget) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onActivate();
    }
  };
  return (
    <tr
      className={cx(
        styles.row,
        onActivate && styles.clickable,
        selected && styles.selected,
        className,
      )}
      onClick={onActivate}
      onKeyDown={onActivate ? onKeyDown : undefined}
      tabIndex={onActivate ? 0 : undefined}
      aria-selected={selected}
      {...rest}
    >
      {children}
    </tr>
  );
}

export interface ThProps extends Omit<ThHTMLAttributes<HTMLTableCellElement>, 'align'> {
  /** Field-type icon shown before the header label. */
  icon?: ReactNode;
  align?: 'start' | 'end';
}

export function Th({ icon, align = 'start', className, children, ...rest }: ThProps) {
  return (
    <th scope="col" className={cx(styles.th, align === 'end' && styles.end, className)} {...rest}>
      <span className={styles.thInner}>
        {icon && (
          <span className={styles.thIcon} aria-hidden>
            {icon}
          </span>
        )}
        {children}
      </span>
    </th>
  );
}

export interface TdProps extends Omit<TdHTMLAttributes<HTMLTableCellElement>, 'align'> {
  align?: 'start' | 'end';
  muted?: boolean;
}

export function Td({ align = 'start', muted, className, children, ...rest }: TdProps) {
  return (
    <td
      className={cx(styles.td, align === 'end' && styles.end, muted && styles.muted, className)}
      {...rest}
    >
      {children}
    </td>
  );
}

import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { IconX } from '@tabler/icons-react';

import styles from './Chip.module.css';
import { cx } from '../../lib/cx';

export interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon?: ReactNode;
  /** Highlights an applied filter. */
  active?: boolean;
  /** Renders a remove button; its accessible name is removeLabel. */
  onRemove?: () => void;
  removeLabel?: string;
}

/** Toolbar chip, e.g. a filter or sort control. */
export function Chip({
  icon,
  active,
  onRemove,
  removeLabel = 'Remove',
  className,
  children,
  type = 'button',
  ...rest
}: ChipProps) {
  return (
    <span className={cx(styles.chip, active && styles.active, className)}>
      {rest.onClick ? (
        <button type={type} className={styles.main} {...rest}>
          {icon}
          <span className={styles.label}>{children}</span>
        </button>
      ) : (
        // Without a click handler the chip only shows a value; a button would be a dead tab stop.
        <span className={cx(styles.main, styles.static)}>
          {icon}
          <span className={styles.label}>{children}</span>
        </span>
      )}
      {onRemove && (
        <button type="button" className={styles.remove} onClick={onRemove} aria-label={removeLabel}>
          <IconX size={12} aria-hidden />
        </button>
      )}
    </span>
  );
}

export type LeadStatusTone = 'new' | 'contacted' | 'appointment' | 'visited' | 'sale' | 'cancelled';

export type Tone = LeadStatusTone | 'neutral' | 'accent' | 'warning' | 'danger' | 'info';

export interface BadgeProps {
  tone?: Tone;
  children: ReactNode;
  className?: string;
  title?: string;
}

/** Non-interactive label: lead status, role, access level, counts. */
export function Badge({ tone = 'neutral', children, className, title }: BadgeProps) {
  return (
    <span className={cx(styles.badge, styles[`tone-${tone}`], className)} title={title}>
      {children}
    </span>
  );
}

export interface StatusChipProps {
  status: LeadStatusTone;
  /** Translated label; the UI package has no copy of its own. */
  label: string;
}

export function StatusChip({ status, label }: StatusChipProps) {
  return (
    <Badge tone={status} className={styles.status}>
      {label}
    </Badge>
  );
}

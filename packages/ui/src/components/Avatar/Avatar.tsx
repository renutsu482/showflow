import styles from './Avatar.module.css';
import { cx } from '../../lib/cx';

export interface AvatarProps {
  name: string;
  size?: 'sm' | 'md';
  /** Square for workspaces, round for people. */
  shape?: 'square' | 'round';
  className?: string;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '?';
  const last = parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '';
  return (first + last).toUpperCase();
}

export function Avatar({ name, size = 'md', shape = 'round', className }: AvatarProps) {
  return (
    <span className={cx(styles.avatar, styles[size], styles[shape], className)} aria-hidden>
      {initials(name)}
    </span>
  );
}

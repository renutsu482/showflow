import { cx } from '@showflow/ui';

import styles from './editor.module.css';

/** A few choices side by side, one of them active. */
export function Toggle<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string; lang?: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className={styles.toggle}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          lang={option.lang}
          aria-pressed={value === option.value}
          className={cx(styles.toggleItem, value === option.value && styles.toggleActive)}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

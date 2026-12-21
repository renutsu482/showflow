import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from 'react';

import styles from './Field.module.css';
import { cx } from '../../lib/cx';

interface ControlProps {
  id?: string;
  'aria-describedby'?: string;
  invalid?: boolean;
  required?: boolean;
}

export interface FieldProps {
  label: ReactNode;
  /** A single form control; receives id, aria-describedby and invalid. */
  children: ReactElement<ControlProps>;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  className?: string;
}

/** Label, hint and error for one control, wired up for screen readers. */
export function Field({ label, children, hint, error, required, className }: FieldProps) {
  const generated = useId();
  const id = (isValidElement(children) && children.props.id) || generated;
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className={cx(styles.field, className)}>
      <label htmlFor={id} className={styles.label}>
        {label}
        {required && (
          <span className={styles.required} aria-hidden>
            *
          </span>
        )}
      </label>
      {cloneElement(children, {
        id,
        'aria-describedby': describedBy,
        invalid: Boolean(error) || undefined,
        required: required || undefined,
      })}
      {hint && (
        <p id={hintId} className={styles.hint}>
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
    </div>
  );
}

export interface FieldsetProps {
  legend: ReactNode;
  children: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  className?: string;
}

/** Groups related controls such as a list of checkboxes. */
export function Fieldset({ legend, children, hint, error, className }: FieldsetProps) {
  const id = useId();
  return (
    <fieldset
      className={cx(styles.field, styles.fieldset, className)}
      aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
    >
      <legend className={styles.label}>{legend}</legend>
      {hint && (
        <p id={`${id}-hint`} className={styles.hint}>
          {hint}
        </p>
      )}
      <div className={styles.group}>{children}</div>
      {error && (
        <p id={`${id}-error`} className={styles.error}>
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** Vertical stack of fields with consistent spacing. */
export function FormStack({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx(styles.stack, className)}>{children}</div>;
}

/** Fields side by side; collapses to one column on narrow screens. */
export function FormRow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx(styles.row, className)}>{children}</div>;
}

import type { LeadStatus } from '@showflow/shared';
import { useTranslation } from 'react-i18next';
import { cx } from '@showflow/ui';

import styles from './leads.module.css';

const STEPS = ['new', 'contacted', 'appointment', 'visited', 'sale'] satisfies LeadStatus[];

/** The way of a request as clickable steps. Cancelled is not a step: it asks for a reason. */
export function StatusSteps({
  status,
  editable,
  pending,
  onChange,
}: {
  status: LeadStatus;
  editable: boolean;
  /** A change is being saved. Not `disabled`, which would drop the focus. */
  pending: boolean;
  onChange: (status: LeadStatus) => void;
}) {
  const { t } = useTranslation();
  const current = STEPS.findIndex((step) => step === status);
  return (
    <div className={styles.steps} role="group" aria-label={t('leads.columns.status')}>
      {STEPS.map((step, index) => (
        <button
          key={step}
          type="button"
          className={cx(styles.step, index <= current && styles.stepDone)}
          aria-pressed={index === current}
          disabled={!editable}
          aria-disabled={pending || undefined}
          onClick={() => !pending && index !== current && onChange(step)}
        >
          {t(`leadStatus.${step}`)}
        </button>
      ))}
    </div>
  );
}

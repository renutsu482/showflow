import { PASSWORD_MIN_LENGTH } from '@showflow/shared';
import type { TFunction } from 'i18next';

/** Client-side check before the API validates the same policy. */
export function passwordErrors(t: TFunction, password: string, confirm: string) {
  return {
    password:
      password.length < PASSWORD_MIN_LENGTH
        ? t('validation.passwordLength', { min: PASSWORD_MIN_LENGTH })
        : undefined,
    confirm: confirm !== password ? t('validation.passwordMismatch') : undefined,
  };
}

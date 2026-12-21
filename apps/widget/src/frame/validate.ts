import type { Messages } from './i18n';
import type { FieldName, FormConfig, FormValues } from './types';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9 ()./-]{5,30}$/;

/** Client-side checks; the API validates again. Returns messages by field. */
export function validate(
  values: FormValues,
  config: FormConfig,
  t: Messages,
): Partial<Record<FieldName, string>> {
  const errors: Partial<Record<FieldName, string>> = {};
  if (!values.locationId) errors.locationId = t.requiredChoice;

  const date = config.fields.preferredDate;
  if (date.enabled) {
    if (!values.preferredDate) {
      if (date.required) errors.preferredDate = t.required;
    } else if (
      values.preferredDate < config.dateRange.min ||
      values.preferredDate > config.dateRange.max
    ) {
      errors.preferredDate = t.invalidDate;
    }
  }

  if (config.fields.interest.enabled && config.fields.interest.required && !values.interest) {
    errors.interest = t.requiredChoice;
  }

  if (!values.name.trim()) errors.name = t.required;
  if (!values.email.trim()) errors.email = t.required;
  else if (!EMAIL.test(values.email.trim())) errors.email = t.invalidEmail;
  const phone = values.phone.trim();
  if (!phone) errors.phone = t.required;
  else if (!PHONE.test(phone) || phone.replace(/\D/g, '').length < 5) errors.phone = t.invalidPhone;

  if (!values.privacy) errors.privacy = t.privacyRequired;
  return errors;
}

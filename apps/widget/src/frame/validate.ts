import type { Messages } from './i18n';
import type { FormConfig, FormValues } from './types';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^\+?[0-9 ()./-]{5,30}$/;

/** Days to wish for at the chosen branch. */
export const dateRangeOf = (config: FormConfig, locationId: string) =>
  config.locations.find((l) => l.id === locationId)?.dateRange ?? config.dateRange;

/** Client-side checks; the API validates again. Returns messages by field id. */
export function validate(
  values: FormValues,
  config: FormConfig,
  t: Messages,
  /** Ids of the fields on screen; the others are not checked. */
  shown: Set<string>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!values.locationId) errors.locationId = t.requiredChoice;

  const date = config.fields.find((f) => f.type === 'preferredDate');
  if (date && shown.has(date.id)) {
    const range = dateRangeOf(config, values.locationId);
    if (!values.preferredDate) {
      if (date.required) errors.preferredDate = t.required;
    } else if (values.preferredDate < range.min || values.preferredDate > range.max) {
      errors.preferredDate = t.invalidDate;
    }
  }

  const interest = config.fields.find((f) => f.type === 'interest');
  if (interest?.required && shown.has(interest.id) && !values.interest)
    errors.interest = t.requiredChoice;

  for (const { id, type, required } of config.fields) {
    if (!required || !id.startsWith('f_') || !shown.has(id)) continue;
    const answer = values.answers[id];
    if (answer === undefined || answer === false) {
      const isChoice = type === 'select' || type === 'multiselect' || type === 'checkbox';
      errors[id] = isChoice ? t.requiredChoice : t.required;
    }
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

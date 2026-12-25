import type { TFunction } from 'i18next';

import { ApiError, NetworkError } from '../api/client';

/**
 * Message for an API error. Specific codes are mapped by the caller first;
 * this covers what every form shares.
 */
export function errorMessage(t: TFunction, err: unknown, byCode: Record<string, string> = {}) {
  if (err instanceof ApiError) {
    const specific = byCode[err.code];
    if (specific) return specific;
    if (err.code === 'appointment_cancelled') return t('errors.appointmentCancelled');
    if (err.status === 429) return t('errors.rateLimited');
    if (err.status === 403) return t('errors.forbidden');
    if (err.status === 404) return t('errors.notFound');
  }
  if (err instanceof NetworkError) return t('errors.network');
  return t('errors.generic');
}

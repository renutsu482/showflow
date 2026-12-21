import type { Attribution, ConsentKind, TimeWindow } from '@showflow/shared/constants';

export type Locale = 'de' | 'en';

export interface FieldSetting {
  enabled: boolean;
  required: boolean;
}

/** Response of GET /widget/f/:key/config. */
export interface FormConfig {
  token: string;
  locale: Locale;
  company: string;
  locations: Array<{ id: string; name: string; city: string }>;
  fields: { preferredDate: FieldSetting; interest: FieldSetting };
  interestOptions: string[];
  timeWindows: TimeWindow[];
  privacyPolicyUrl: string;
  dateRange: { min: string; max: string };
  consents: Record<ConsentKind, { id: string; text: string }>;
}

export interface FormValues {
  locationId: string;
  preferredDate: string;
  timeWindow: string;
  interest: string;
  name: string;
  email: string;
  phone: string;
  website: string;
  privacy: boolean;
  marketing: boolean;
  sms: boolean;
}

export type FieldName = keyof FormValues;

export interface LeadRequest {
  token: string;
  website: string;
  parentOrigin: string;
  locale: Locale;
  locationId: string;
  preferredDate: string | null;
  timeWindow: TimeWindow | null;
  interest: string | null;
  name: string;
  email: string;
  phone: string;
  consents: Record<ConsentKind, boolean>;
  consentTextIds: Record<ConsentKind, string>;
  attribution: Attribution;
}

export type SubmitResult =
  { ok: true } | { ok: false; status: number; code?: string; fields?: Array<{ path: string }> };

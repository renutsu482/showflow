import type {
  AnswerValue,
  Attribution,
  ConsentKind,
  FormDesign,
  FormField,
  FormTexts,
  FormThanks,
  TimeWindow,
} from '@showflow/shared/constants';

export type Locale = 'de' | 'en';

/** Response of GET /widget/f/:key/config. */
export interface FormConfig {
  token: string;
  locale: Locale;
  company: string;
  locations: Array<{
    id: string;
    name: string;
    city: string;
    country?: string;
    timezone?: string;
    /** Days to wish for, in the zone of the branch. */
    dateRange?: { min: string; max: string };
  }>;
  /** In display order; the consent block follows. */
  fields: FormField[];
  texts: FormTexts;
  accentColor: string;
  design: FormDesign;
  thanks: FormThanks;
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
  answers: Record<string, AnswerValue>;
  privacy: boolean;
  marketing: boolean;
  sms: boolean;
}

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
  answers: Record<string, AnswerValue>;
  /** Values of hidden fields; the API uses the default of those that are missing. */
  hidden: Record<string, string>;
  consents: Record<ConsentKind, boolean>;
  consentTextIds: Record<ConsentKind, string>;
  attribution: Attribution;
}

export type SubmitResult =
  { ok: true } | { ok: false; status: number; code?: string; fields?: Array<{ path: string }> };

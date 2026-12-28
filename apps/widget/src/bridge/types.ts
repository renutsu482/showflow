import type { AnswerValue, ConsentKind } from '@showflow/shared/constants';

/** What the code of a custom form sees. Documented in the README; only add to it. */
export interface Branch {
  id: string;
  name: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
  phone: string;
  photoUrl: string;
  timeZone: string;
}

export interface Field {
  id: string;
  type: string;
  label: string;
  required: boolean;
  /** `value` goes into the request, `label` is in the visitor's language. */
  options: Array<{ value: string; label: string }>;
}

export interface FormInfo {
  language: 'de' | 'en';
  company: string;
  mode: 'page' | 'popup';
  branches: Branch[];
  fields: Field[];
  /** First and last day to wish for, by branch id. */
  days: Record<string, { min: string; max: string }>;
}

export interface ShowflowRequest {
  branchId: string;
  day?: string;
  time?: string;
  interest?: string;
  name: string;
  email: string;
  phone: string;
  answers?: Record<string, AnswerValue>;
}

/** Keys of `fields`: names of the request, "privacy", or the id of an own question. */
export type ShowflowResult =
  { ok: true } | { ok: false; message: string; fields: Record<string, string> };

export interface Showflow {
  ready: Promise<FormInfo>;
  times(branchId: string, day: string): string[];
  formatDate(branchId: string, day: string, options?: Intl.DateTimeFormatOptions): string;
  formatTime(branchId: string, time: string): string;
  /** The visitor's own time for a time of the branch; null when their clocks agree. */
  visitorTime(branchId: string, day: string, time: string): string | null;
  submit(request: ShowflowRequest): Promise<ShowflowResult>;
  close(): void;
  onOpen(callback: () => void): void;
}

/** What the form page sends to the bridge, besides the code. */
export interface CustomData extends FormInfo {
  wishes: Record<string, { wishDays: number[]; wishTimes: string[] }>;
  consents: Record<ConsentKind, string>;
  privacyPolicyUrl: string;
  privacyLink: string;
}

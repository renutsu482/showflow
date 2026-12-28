import type {
  AppointmentStatus,
  FollowUpStatus,
  ChannelType,
  ConsentKind,
  FormDesign,
  FormField,
  FormTexts,
  FormMail,
  FormThanks,
  LeadAnswer,
  LeadStatus,
  Locale,
  NotificationChannel,
  NotificationKind,
  NotificationStatus,
  Permissions,
  SystemRoleKey,
  TimeWindow,
  WebhookDeliveryStatus,
} from '@showflow/shared';

import type { Language } from '../i18n';

export interface Me {
  user: { id: string; email: string; name: string; phone: string | null; locale: Language };
  tenant: { id: string; name: string; slug: string } | null;
  tenants: Array<{ id: string; name: string; slug: string }>;
  role: {
    id: string;
    key: SystemRoleKey | null;
    name: string;
    permissions: Permissions;
    piiAccess: boolean;
    locationScoped: boolean;
  } | null;
  /** null: all locations. */
  locationIds: string[] | null;
}

export interface Role {
  id: string;
  key: SystemRoleKey | null;
  name: string;
  isSystem: boolean;
  permissions: Permissions;
  piiAccess: boolean;
  locationScoped: boolean;
}

export interface Location {
  id: string;
  name: string;
  street: string;
  postalCode: string;
  city: string;
  country: string;
  timezone: string;
  leadContactMembershipId: string | null;
  backupContactMembershipId: string | null;
  escalationMinutes: number;
  /** Hours before an appointment at which the customer is reminded; empty: never. */
  reminderHours: number[];
  phone: string;
  photoUrl: string;
  /** ISO days and local times customers may wish for. */
  wishDays: number[];
  wishTimes: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Member {
  id: string;
  userId: string;
  name: string;
  email: string;
  roleId: string;
  roleKey: SystemRoleKey | null;
  roleName: string;
  /** Whether the member has a mobile number for SMS notifications. */
  hasPhone: boolean;
  createdAt: string;
  locationIds: string[];
}

export interface MemberOption {
  id: string;
  name: string;
  hasPhone: boolean;
}

export interface Invitation {
  id: string;
  email: string;
  roleId: string;
  locationIds: string[];
  locale: Language;
  expiresAt: string;
  createdAt: string;
}

export interface InvitationPreview {
  tenantName: string;
  email: string;
  role: { key: SystemRoleKey | null; name: string };
  locale: Language;
  expiresAt: string;
  accountExists: boolean;
}

export interface AuditEntry {
  id: number;
  action: string;
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
  createdAt: string;
  actor: { id: string; name: string } | null;
  /** For membership entries: whose membership, also after it ended. */
  memberName?: string | null;
}

export interface AuditPage {
  entries: AuditEntry[];
  nextBefore: number | null;
}

export interface WidgetForm {
  id: string;
  publicKey: string;
  name: string;
  active: boolean;
  /** Drawn by the business's own code, which is loaded separately. */
  custom: boolean;
  allowedOrigins: string[];
  privacyPolicyUrl: string;
  fields: FormField[];
  texts: FormTexts;
  accentColor: string;
  design: FormDesign;
  thanks: FormThanks;
  mail: FormMail;
  createdAt: string;
  updatedAt: string;
}

/** What the form preview shows besides the form's own settings. */
export interface PreviewData {
  locale: Locale;
  company: string;
  locations: Array<{
    id: string;
    name: string;
    city: string;
    country?: string;
    timezone?: string;
    dateRange?: { min: string; max: string };
    wishDays?: number[];
    wishTimes?: string[];
  }>;
  timeWindows: TimeWindow[];
  dateRange: { min: string; max: string };
  consents: Record<ConsentKind, { id: string; text: string }>;
}

/** Who is told about a request of a form. Names only. */
export interface FormNotifications {
  branches: Array<{
    id: string;
    name: string;
    first: string[];
    sms: boolean;
    escalationMinutes: number;
    /** Empty without a branch lead: then everyone is told at once. */
    then: string[];
  }>;
  /** Membership ids, in the order of `eligible`. */
  recipients: string[];
  eligible: Array<{ membershipId: string; name: string; allBranches: boolean }>;
}

export interface WebhookDelivery {
  id: string;
  /** Null for a test. */
  leadId: string | null;
  status: WebhookDeliveryStatus;
  attempts: number;
  nextAttemptAt: string;
  responseStatus: number | null;
  /** timeout, connection_failed, blocked_address or http_<status>. */
  lastError: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface Webhook {
  id: string;
  formId: string;
  name: string;
  url: string;
  active: boolean;
  secret: string;
  createdAt: string;
  updatedAt: string;
  /** Only in the list. */
  lastDelivery?: Pick<WebhookDelivery, 'status' | 'lastError' | 'createdAt'> | null;
}

export interface FormsResponse {
  forms?: WidgetForm[];
  form?: WidgetForm;
  embed: { scriptUrl: string };
}

/** Public view of a lead behind an acknowledge link (no customer data). */
export interface AckSummary {
  tenantName: string;
  locationName: string | null;
  receivedAt: string;
  acknowledged: { at: string; by: string | null } | null;
}

/** What the link in an appointment email shows; no customer data. */
export interface AppointmentLink {
  tenantName: string;
  locationName: string;
  address: string | null;
  timezone: string;
  country: string;
  startsAt: string;
  endsAt: string;
  cancelled: boolean;
  wish: { day: string; timeWindow: TimeWindow | null } | null;
  locale: string;
}

// --- Leads workspace -----------------------------------------------------------------

export interface LeadListItem {
  id: string;
  name: string;
  email: string;
  phone: string;
  status: LeadStatus;
  locationId: string | null;
  locationName: string | null;
  channel: string;
  channelType: ChannelType;
  interest: string | null;
  preferredDate: string | null;
  timeWindow: TimeWindow | null;
  /** Exact local time of the branch instead of a time of day. */
  preferredTime: string | null;
  duplicateOfLeadId: string | null;
  acknowledgedAt: string | null;
  escalatedAt: string | null;
  createdAt: string;
}

export interface LeadsPage {
  leads: LeadListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface LeadBoard {
  columns: Array<{ status: LeadStatus; total: number; leads: LeadListItem[] }>;
}

export interface LeadEvent {
  id: string;
  type: string;
  data: Record<string, unknown>;
  actorName: string | null;
  createdAt: string;
}

export interface LeadNotification {
  id: string;
  kind: NotificationKind;
  channel: NotificationChannel;
  status: NotificationStatus;
  recipient: 'customer' | 'staff';
  recipientName: string | null;
  scheduledFor: string;
  sentAt: string | null;
  createdAt: string;
}

export interface LeadAppointment {
  id: string;
  locationId: string;
  locationName: string;
  /** Zone of the branch; appointments are always shown in it. */
  timezone: string;
  startsAt: string;
  endsAt: string;
  status: AppointmentStatus;
  note: string | null;
  /** The customer asked for another time with the link in the email. */
  rescheduleRequestedAt: string | null;
  /** YYYY-MM-DD */
  rescheduleDay: string | null;
  rescheduleWindow: TimeWindow | null;
  /** Null without access to personal data. */
  rescheduleMessage: string | null;
}

export interface LeadFollowUp {
  id: string;
  /** YYYY-MM-DD */
  dueOn: string;
  /** HH:mm */
  dueTime: string | null;
  note: string | null;
  assigneeUserId: string | null;
  assigneeName: string | null;
  status: FollowUpStatus;
}

export interface FollowUp extends Omit<LeadFollowUp, 'status'> {
  leadId: string;
  name: string;
  email: string;
  phone: string;
  leadStatus: LeadStatus;
  locationId: string | null;
  locationName: string | null;
}

export interface FollowUpList {
  /** Today in Europe/Berlin, as the API counts it. */
  today: string;
  total: number;
  /** People with open follow-ups, for the filter. */
  assignees: Array<{ id: string; name: string }>;
  followUps: FollowUp[];
}

export interface LeadDetail {
  lead: LeadListItem & {
    timezone: string;
    locale: Locale;
    utmSource: string | null;
    utmMedium: string | null;
    utmCampaign: string | null;
    utmContent: string | null;
    utmTerm: string | null;
    gclid: string | null;
    fbclid: string | null;
    referrer: string | null;
    landingPage: string | null;
    duplicateOf: { id: string; createdAt: string } | null;
    repeatCount: number;
    acknowledgedBy: string | null;
    /** What the form called the interest; null for the standard label. */
    interestLabel: string | null;
    /** Answers to the form's own questions; values are null without access to personal data. */
    answers: LeadAnswer[];
  };
  consents: Array<{
    kind: 'privacy' | 'marketing' | 'sms';
    granted: boolean;
    text: string;
    documentUrl: string | null;
    source: string;
    createdAt: string;
  }>;
  events: LeadEvent[];
  notifications: LeadNotification[];
  sales: Array<{
    id: string;
    /** Null without access to personal data. */
    orderNo: string | null;
    amountCents: number;
    soldOn: string;
    cancelled: boolean;
  }>;
  appointments: LeadAppointment[];
  /** Newest first; at most one is open. Empty without access to follow-ups. */
  followUps: LeadFollowUp[];
}

export interface CalendarAppointment extends LeadAppointment {
  leadId: string;
  name: string;
  email: string;
  phone: string;
  leadStatus: LeadStatus;
  interest: string | null;
}

export interface SaleImportResult {
  id: string;
  total: number;
  created: number;
  updated: number;
  matched: number;
  unmatched: number;
  review: number;
  cancelled: number;
}

export interface SaleImport extends SaleImportResult {
  source: 'csv' | 'webhook';
  fileName: string | null;
  createdByName: string | null;
  createdAt: string;
  undoneAt: string | null;
  canUndo: boolean;
}

/** A sale whose email and phone belong to different customers. */
export interface SaleReview {
  id: string;
  orderNo: string;
  amountCents: number;
  soldOn: string;
  cancelled: boolean;
  candidates: Array<{
    id: string;
    name: string;
    email: string;
    phone: string;
    status: LeadStatus;
    locationName: string | null;
    createdAt: string;
  }>;
}

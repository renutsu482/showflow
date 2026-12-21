import type { FormFields, Permissions, SystemRoleKey } from '@showflow/shared';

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
  allowedOrigins: string[];
  privacyPolicyUrl: string;
  fields: FormFields;
  interestOptions: string[];
  createdAt: string;
  updatedAt: string;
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

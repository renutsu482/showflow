import { useTranslation } from 'react-i18next';

import type { AuditEntry, Location, Member, Role } from '../../api/types';
import { roleName } from '../../components/roleName';
import { formatNumber } from '../../i18n/format';

type Values = Record<string, unknown>;

/** Shown elsewhere in the entry: the object's name and the link to the request. */
const HIDDEN = new Set(['userId', 'leadId']);

const isObject = (value: unknown): value is Values =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** One flat list of fields, whatever shape the API wrote: `changes`, `before`/`after` or plain. */
export function auditFields(metadata: Values | null): [string, unknown][] {
  const { changes, before, after, ...rest } = metadata ?? {};
  const fields: Values = { ...rest };
  if (isObject(changes)) Object.assign(fields, changes);
  if (isObject(after)) {
    for (const [key, to] of Object.entries(after)) {
      const from = isObject(before) ? before[key] : undefined;
      if (!same(from, to)) fields[key] = { from, to };
    }
  }
  return Object.entries(fields).filter(([key]) => !HIDDEN.has(key));
}

/** What an entry recorded, in words: labels for fields, names for ids. */
export function AuditDetails({
  entry,
  members,
  roles,
  locations,
}: {
  entry: AuditEntry;
  members: Member[];
  roles: Role[];
  locations: Location[];
}) {
  const { t } = useTranslation();

  const label = (key: string, parent?: string) =>
    parent === 'permissions'
      ? t(`modules.${key}`, { defaultValue: key })
      : t(`audit.fields.${key}`, { defaultValue: key });

  const text = (key: string, value: string, parent?: string): string => {
    if (parent === 'permissions') return t(`access.${value}`, { defaultValue: value });
    switch (key) {
      case 'status':
        return t(
          `${entry.entityType === 'appointment' ? 'appointmentStatus' : 'leadStatus'}.${value}`,
          {
            defaultValue: value,
          },
        );
      case 'roleId':
      case 'fromRoleId':
      case 'toRoleId': {
        const role = roles.find((r) => r.id === value);
        return role ? roleName(t, role) : value;
      }
      case 'locationId':
      case 'locationIds':
        return locations.find((l) => l.id === value)?.name ?? value;
      case 'leadContactMembershipId':
      case 'backupContactMembershipId':
      case 'recipientMembershipIds':
        return members.find((m) => m.id === value)?.name ?? value;
      case 'country':
        return t(`locations.countries.${value}`, { defaultValue: value });
      case 'fields':
        return label(value);
      default:
        return value;
    }
  };

  const format = (key: string, value: unknown, parent?: string): string => {
    if (value === null || value === undefined || value === '') return t('common.notSet');
    if (typeof value === 'boolean') return t(value ? 'audit.yes' : 'audit.no');
    if (typeof value === 'number') return formatNumber(value);
    if (typeof value === 'string') return text(key, value, parent);
    if (Array.isArray(value)) {
      return value.length > 0
        ? value.map((v) => format(key, v, parent)).join(', ')
        : t('common.notSet');
    }
    if (!isObject(value)) return JSON.stringify(value);
    if ('to' in value) {
      const { from, to } = value;
      if (isObject(from) && isObject(to)) {
        return Object.keys(to)
          .filter((k) => !same(from[k], to[k]))
          .map((k) => `${label(k, key)}: ${format(k, { from: from[k], to: to[k] }, key)}`)
          .join(', ');
      }
      return `${format(key, from, parent)} → ${format(key, to, parent)}`;
    }
    return Object.entries(value)
      .map(([k, v]) =>
        isObject(v)
          ? `${label(k, key)} (${format(k, v, key)})`
          : `${label(k, key)}: ${format(k, v, key)}`,
      )
      .join(', ');
  };

  return auditFields(entry.metadata).map(([key, value]) => (
    <div key={key}>
      {label(key)}: {format(key, value)}
    </div>
  ));
}

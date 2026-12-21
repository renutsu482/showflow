import type { TFunction } from 'i18next';

import type { Role } from '../api/types';

/** System roles are translated by key; custom roles keep their given name. */
export function roleName(t: TFunction, role: Pick<Role, 'key' | 'name'>): string {
  return role.key ? t(`roles.keys.${role.key}`) : role.name;
}

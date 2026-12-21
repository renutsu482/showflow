import { hasAccess, type Module } from '@showflow/shared';

import type { Me } from '../api/types';

export type AccessRule = readonly [Module, 'view' | 'edit'];

/** True if the active role meets any of the rules. The API checks again. */
export function can(me: Me | null | undefined, ...anyOf: AccessRule[]): boolean {
  const permissions = me?.role?.permissions;
  if (!permissions) return false;
  return anyOf.some(([module, level]) => hasAccess(permissions, module, level));
}

/**
 * Only same-site paths are accepted as a post-login destination; anything
 * else (absolute URLs, protocol-relative //host, backslashes) falls back to /.
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return '/';
  return next;
}

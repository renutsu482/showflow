import type { Permissions, SystemRoleKey } from '@showflow/shared';
import type { Logger } from 'pino';

import type { Database } from './db/client.js';
import type { Env } from './env.js';
import type { JobQueue } from './jobs/queue.js';
import type { Mailer } from './mail/mailer.js';

export interface AppDeps {
  env: Env;
  db: Database;
  mailer: Mailer;
  logger: Logger;
  jobs: JobQueue;
}

/** Set by the session middleware when a valid session cookie is present. */
export interface SessionAuth {
  sessionId: string;
  userId: string;
  activeTenantId: string | null;
}

/** Set by requireAuth: the signed-in member of the active tenant. */
export interface TenantContext {
  tenantId: string;
  userId: string;
  membershipId: string;
  role: {
    id: string;
    key: SystemRoleKey | null;
    name: string;
    permissions: Permissions;
    piiAccess: boolean;
    locationScoped: boolean;
  };
  /** Location ids the member may access; null means all locations of the tenant. */
  locationIds: string[] | null;
}

/** Request metadata recorded with every audit entry. */
export interface AuditRequestContext {
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: SessionAuth;
      ctx?: TenantContext;
      auditContext: AuditRequestContext;
    }
  }
}

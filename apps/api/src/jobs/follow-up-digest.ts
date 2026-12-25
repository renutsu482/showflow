import { canSeeFollowUps } from '@showflow/shared';
import { and, eq, isNull, lte, sql } from 'drizzle-orm';

import { loadTenantContext } from '../auth/context.js';
import { withContext } from '../db/client.js';
import { followUps, leads, memberships, tenants, users } from '../db/schema.js';
import { today } from '../leads/follow-ups.js';
import { locationScope } from '../leads/service.js';
import { followUpDigestEmail } from '../mail/templates.js';
import type { WorkerDeps } from './handlers.js';
import { QUEUES, type FollowUpDigestJob } from './queue.js';

/** Queues the morning email for members with due follow-ups; runs with the sweep. */
export async function queueFollowUpDigests(deps: WorkerDeps): Promise<void> {
  const at = deps.now ? deps.now() : new Date();
  const result = await deps.db.execute<{ tenant_id: string; user_id: string }>(
    sql`select tenant_id, user_id from due_follow_up_digests(${at.toISOString()}::timestamptz, 200)`,
  );
  for (const row of result.rows) {
    await deps.jobs.send(
      QUEUES.followUpDigest,
      { tenantId: row.tenant_id, userId: row.user_id },
      { singletonKey: `${row.tenant_id}:${row.user_id}` },
    );
  }
}

/** One email a day per member, with numbers only. Throws on delivery errors so it is retried. */
export async function sendFollowUpDigest(deps: WorkerDeps, job: FollowUpDigestJob): Promise<void> {
  const day = today(deps.now ? deps.now() : new Date());
  const { tenantId, userId } = job;
  const membership = and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId));

  const message = await withContext(deps.db, { tenantId }, async (tx) => {
    const member = await loadTenantContext(tx, tenantId, userId);
    if (!member) return null;
    const [person] = await tx
      .select({
        email: users.email,
        locale: users.locale,
        tenantName: tenants.name,
        handledOn: memberships.followUpDigestOn,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .innerJoin(tenants, eq(tenants.id, memberships.tenantId))
      .where(membership)
      .limit(1);
    if (!person || (person.handledOn && person.handledOn >= day)) return null;
    // The role or branches may have changed since the follow-up was planned.
    const due = canSeeFollowUps(member.role)
      ? await tx
          .select({ dueOn: followUps.dueOn })
          .from(followUps)
          .innerJoin(leads, eq(leads.id, followUps.leadId))
          .where(
            and(
              eq(followUps.tenantId, tenantId),
              eq(followUps.assigneeUserId, userId),
              eq(followUps.status, 'open'),
              lte(followUps.dueOn, day),
              isNull(leads.anonymizedAt),
              locationScope(member),
            ),
          )
      : [];
    return followUpDigestEmail({
      to: person.email,
      locale: person.locale,
      tenantName: person.tenantName,
      dueToday: due.filter((f) => f.dueOn === day).length,
      overdue: due.filter((f) => f.dueOn < day).length,
      url: new URL('/followups?assignee=me', deps.env.APP_BASE_URL).href,
    });
  });
  if (message) await deps.mailer.send(message);
  await withContext(deps.db, { tenantId }, (tx) =>
    tx.update(memberships).set({ followUpDigestOn: day }).where(membership),
  );
}

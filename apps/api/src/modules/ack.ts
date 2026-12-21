/**
 * Public acknowledge links from lead notifications. The link opens a page in the web app,
 * which looks the token up and acknowledges with an explicit click (POST), so mail scanners
 * that open links do not acknowledge leads. No customer data is returned.
 */
import { ackBodySchema } from '@showflow/shared';
import { eq, sql } from 'drizzle-orm';
import { Router } from 'express';

import { withContext, type Database, type Transaction } from '../db/client.js';
import { leadEvents, leads, locations, tenants, users } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { limiter } from '../lib/http.js';
import { hashToken } from '../lib/tokens.js';
import type { AppDeps } from '../types.js';

type AckTarget = {
  id: string;
  tenant_id: string;
  lead_id: string;
  recipient_user_id: string | null;
  expires_at: Date | null;
};

async function findTarget(db: Database, token: string): Promise<AckTarget> {
  const result = await db.execute<AckTarget>(
    sql`select * from find_ack_notification(${hashToken(token)})`,
  );
  const row = result.rows[0];
  if (!row) throw new AppError(404, 'invalid_token', 'This link is not valid');
  if (!row.expires_at || new Date(row.expires_at).getTime() < Date.now()) {
    throw new AppError(410, 'expired', 'This link has expired');
  }
  return row;
}

async function summary(tx: Transaction, leadId: string) {
  const [row] = await tx
    .select({
      receivedAt: leads.createdAt,
      acknowledgedAt: leads.acknowledgedAt,
      acknowledgedBy: users.name,
      locationName: locations.name,
      tenantName: tenants.name,
    })
    .from(leads)
    .innerJoin(tenants, eq(tenants.id, leads.tenantId))
    .leftJoin(locations, eq(locations.id, leads.locationId))
    .leftJoin(users, eq(users.id, leads.acknowledgedByUserId))
    .where(eq(leads.id, leadId))
    .limit(1);
  if (!row) throw new AppError(404, 'invalid_token', 'This link is not valid');
  return {
    tenantName: row.tenantName,
    locationName: row.locationName,
    receivedAt: row.receivedAt,
    acknowledged: row.acknowledgedAt
      ? { at: row.acknowledgedAt, by: row.acknowledgedBy ?? null }
      : null,
  };
}

export function ackRouter(deps: AppDeps): Router {
  const { db } = deps;
  const router = Router();
  const limit = limiter({ windowMinutes: 15, limit: 60 });

  router.post('/ack/lookup', limit, async (req, res) => {
    const { token } = ackBodySchema.parse(req.body);
    const target = await findTarget(db, token);
    res.json(
      await withContext(db, { tenantId: target.tenant_id }, (tx) => summary(tx, target.lead_id)),
    );
  });

  router.post('/ack', limit, async (req, res) => {
    const { token } = ackBodySchema.parse(req.body);
    const target = await findTarget(db, token);
    const result = await withContext(db, { tenantId: target.tenant_id }, async (tx) => {
      const [lead] = await tx
        .select({ id: leads.id, acknowledgedAt: leads.acknowledgedAt })
        .from(leads)
        .where(eq(leads.id, target.lead_id))
        .for('update')
        .limit(1);
      if (lead && !lead.acknowledgedAt) {
        await tx
          .update(leads)
          .set({ acknowledgedAt: new Date(), acknowledgedByUserId: target.recipient_user_id })
          .where(eq(leads.id, lead.id));
        await tx.insert(leadEvents).values({
          tenantId: target.tenant_id,
          leadId: lead.id,
          type: 'acknowledged',
          actorUserId: target.recipient_user_id,
          data: { notificationId: target.id },
        });
      }
      return summary(tx, target.lead_id);
    });
    req.log.info({ leadId: target.lead_id }, 'lead acknowledged');
    res.json(result);
  });

  return router;
}

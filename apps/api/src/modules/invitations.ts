import {
  acceptInvitationBodySchema,
  createInvitationBodySchema,
  passwordSchema,
  type Locale,
} from '@showflow/shared';
import { and, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';

import { writeAudit } from '../audit/audit.js';
import { buildMe } from '../auth/me.js';
import { createSession, setSessionCookie } from '../auth/session.js';
import { withContext, type Database, type Transaction } from '../db/client.js';
import {
  invitations,
  locations,
  memberships,
  roles,
  tenants,
  userLocationScopes,
  users,
} from '../db/schema.js';
import type { Env } from '../env.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { limiter, parseId } from '../lib/http.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { generateToken, hashToken } from '../lib/tokens.js';
import type { Mailer } from '../mail/mailer.js';
import { invitationEmail } from '../mail/templates.js';
import { dbContext, requireAuth, requirePermission, tenantContext } from '../middleware/auth.js';
import type { AppDeps } from '../types.js';

/**
 * Checks that the role and locations belong to the tenant (the transaction's
 * RLS context hides other tenants' rows) and returns the location ids that
 * apply: none for roles that are not location-scoped.
 */
export async function resolveRoleAndLocations(
  tx: Transaction,
  tenantId: string,
  roleId: string,
  locationIds: string[],
) {
  const [role] = await tx
    .select()
    .from(roles)
    .where(and(eq(roles.tenantId, tenantId), eq(roles.id, roleId)))
    .limit(1);
  if (!role) throw badRequest('invalid_role', 'Unknown role');

  if (!role.locationScoped) return { role, locationIds: [] as string[] };

  const unique = [...new Set(locationIds)];
  if (unique.length === 0) {
    throw badRequest('locations_required', 'This role requires at least one location');
  }
  const found = await tx
    .select({ id: locations.id })
    .from(locations)
    .where(and(eq(locations.tenantId, tenantId), inArray(locations.id, unique)));
  if (found.length !== unique.length) throw badRequest('invalid_location', 'Unknown location');
  return { role, locationIds: unique };
}

/**
 * Creates an invitation and revokes earlier pending ones for the same email.
 * Must run in a transaction with the tenant's RLS context.
 */
export async function createInvitation(
  tx: Transaction,
  params: {
    tenantId: string;
    email: string;
    roleId: string;
    locationIds: string[];
    locale: Locale;
    invitedByUserId: string | null;
    ttlDays: number;
  },
) {
  const { role, locationIds } = await resolveRoleAndLocations(
    tx,
    params.tenantId,
    params.roleId,
    params.locationIds,
  );

  const [existingMember] = await tx
    .select({ id: memberships.id })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    // Explicit tenant filter: the own_memberships policy also exposes the
    // acting user's memberships in other tenants.
    .where(and(eq(memberships.tenantId, params.tenantId), eq(users.email, params.email)))
    .limit(1);
  if (existingMember) throw conflict('already_member', 'This person is already a member');

  await tx
    .update(invitations)
    .set({ revokedAt: sql`now()` })
    .where(
      and(
        eq(invitations.tenantId, params.tenantId),
        eq(invitations.email, params.email),
        isNull(invitations.acceptedAt),
        isNull(invitations.revokedAt),
      ),
    );

  const token = generateToken();
  const expiresAt = new Date(Date.now() + params.ttlDays * 24 * 60 * 60 * 1000);
  const [invitation] = await tx
    .insert(invitations)
    .values({
      tenantId: params.tenantId,
      email: params.email,
      roleId: role.id,
      locationIds,
      locale: params.locale,
      tokenHash: hashToken(token),
      invitedByUserId: params.invitedByUserId,
      expiresAt,
    })
    .returning();
  if (!invitation) throw new Error('Failed to create invitation');
  return { token, invitation, role };
}

export function invitationUrl(env: Pick<Env, 'APP_BASE_URL'>, token: string): string {
  const url = new URL('/invite', env.APP_BASE_URL);
  url.searchParams.set('token', token);
  return url.href;
}

export async function sendInvitationEmail(
  mailer: Mailer,
  params: {
    to: string;
    locale: Locale;
    tenantName: string;
    inviterName: string | null;
    url: string;
    expiresAt: Date;
  },
): Promise<void> {
  await mailer.send(invitationEmail(params));
}

const invitationRowSchema = z.object({
  id: z.string(),
  tenant_id: z.string(),
  tenant_name: z.string(),
  email: z.string(),
  role_id: z.string(),
  role_key: z.string().nullable(),
  role_name: z.string(),
  location_ids: z.array(z.string()),
  locale: z.enum(['de', 'en']),
  expires_at: z.coerce.date(),
  accepted_at: z.coerce.date().nullable(),
  revoked_at: z.coerce.date().nullable(),
});

/** Looks up an open invitation by token across tenants (SECURITY DEFINER function). */
async function findOpenInvitation(db: Database, token: string) {
  if (token.length === 0 || token.length > 200) return null;
  const result = await db.execute(
    sql`select * from find_invitation_by_token_hash(${hashToken(token)})`,
  );
  const parsed = invitationRowSchema.safeParse(result.rows[0]);
  if (!parsed.success) return null;
  const row = parsed.data;
  if (row.accepted_at || row.revoked_at || row.expires_at.getTime() <= Date.now()) return null;
  return row;
}

export function invitationsRouter(deps: AppDeps): Router {
  const { db, env, mailer } = deps;
  const router = Router();
  const auth = requireAuth(deps);

  router.get('/invitations', auth, requirePermission(['users', 'view']), async (req, res) => {
    const ctx = tenantContext(req);
    const rows = await withContext(db, dbContext(ctx), (tx) =>
      tx
        .select({
          id: invitations.id,
          email: invitations.email,
          roleId: invitations.roleId,
          locationIds: invitations.locationIds,
          locale: invitations.locale,
          expiresAt: invitations.expiresAt,
          createdAt: invitations.createdAt,
        })
        .from(invitations)
        .where(
          and(
            eq(invitations.tenantId, ctx.tenantId),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
            gt(invitations.expiresAt, sql`now()`),
          ),
        )
        .orderBy(desc(invitations.createdAt)),
    );
    res.json({ invitations: rows });
  });

  router.post('/invitations', auth, requirePermission(['users', 'edit']), async (req, res) => {
    const ctx = tenantContext(req);
    const body = createInvitationBodySchema.parse(req.body);

    const result = await withContext(db, dbContext(ctx), async (tx) => {
      const created = await createInvitation(tx, {
        tenantId: ctx.tenantId,
        email: body.email,
        roleId: body.roleId,
        locationIds: body.locationIds,
        locale: body.locale,
        invitedByUserId: ctx.userId,
        ttlDays: env.INVITATION_TTL_DAYS,
      });
      if (created.role.key === 'owner' && ctx.role.key !== 'owner') {
        throw forbidden('Only owners can invite owners');
      }
      const [tenant] = await tx
        .select({ name: tenants.name })
        .from(tenants)
        .where(eq(tenants.id, ctx.tenantId));
      const [inviter] = await tx
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, ctx.userId));
      await writeAudit(tx, req.auditContext, {
        tenantId: ctx.tenantId,
        actorUserId: ctx.userId,
        action: 'invitation.created',
        entityType: 'invitation',
        entityId: created.invitation.id,
        metadata: { roleId: created.role.id, locationIds: created.invitation.locationIds },
      });
      return { ...created, tenantName: tenant?.name ?? '', inviterName: inviter?.name ?? null };
    });

    await sendInvitationEmail(mailer, {
      to: body.email,
      locale: body.locale,
      tenantName: result.tenantName,
      inviterName: result.inviterName,
      url: invitationUrl(env, result.token),
      expiresAt: result.invitation.expiresAt,
    });

    const { tokenHash: _tokenHash, ...invitation } = result.invitation;
    res.status(201).json({ invitation });
  });

  router.delete(
    '/invitations/:id',
    auth,
    requirePermission(['users', 'edit']),
    async (req, res) => {
      const ctx = tenantContext(req);
      const id = parseId(req.params.id);
      await withContext(db, dbContext(ctx), async (tx) => {
        const [revoked] = await tx
          .update(invitations)
          .set({ revokedAt: sql`now()` })
          .where(
            and(
              eq(invitations.tenantId, ctx.tenantId),
              eq(invitations.id, id),
              isNull(invitations.acceptedAt),
              isNull(invitations.revokedAt),
            ),
          )
          .returning({ id: invitations.id });
        if (!revoked) throw notFound();
        await writeAudit(tx, req.auditContext, {
          tenantId: ctx.tenantId,
          actorUserId: ctx.userId,
          action: 'invitation.revoked',
          entityType: 'invitation',
          entityId: id,
        });
      });
      res.status(204).end();
    },
  );

  const publicLimiter = limiter({ windowMinutes: 15, limit: 30 });

  /** Public preview for the accept screen. */
  router.get('/invitations/token/:token', publicLimiter, async (req, res) => {
    const invitation = await findOpenInvitation(db, String(req.params.token));
    if (!invitation) throw notFound('Invitation not found or expired');
    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, invitation.email))
      .limit(1);
    res.json({
      tenantName: invitation.tenant_name,
      email: invitation.email,
      role: { key: invitation.role_key, name: invitation.role_name },
      locale: invitation.locale,
      expiresAt: invitation.expires_at,
      accountExists: Boolean(existing),
    });
  });

  router.post('/invitations/token/:token/accept', publicLimiter, async (req, res) => {
    const body = acceptInvitationBodySchema.parse(req.body);
    const invitation = await findOpenInvitation(db, String(req.params.token));
    if (!invitation) throw notFound('Invitation not found or expired');

    const [existing] = await db
      .select()
      .from(users)
      .where(eq(users.email, invitation.email))
      .limit(1);

    let newPasswordHash: string | null = null;
    if (existing) {
      // The link proves control of the mailbox; the password proves it is the
      // same person as the existing account.
      if (!(await verifyPassword(existing.passwordHash, body.password))) {
        throw new AppError(401, 'invalid_credentials', 'Invalid password');
      }
    } else {
      if (!body.name) throw badRequest('name_required', 'Name is required for a new account');
      newPasswordHash = await hashPassword(passwordSchema.parse(body.password));
    }

    const tenantId = invitation.tenant_id;
    const { userId, session } = await db.transaction(async (tx) => {
      let userId = existing?.id;
      if (!userId) {
        const [created] = await tx
          .insert(users)
          .values({
            email: invitation.email,
            name: body.name as string,
            passwordHash: newPasswordHash as string,
            locale: invitation.locale,
          })
          .returning({ id: users.id });
        if (!created) throw new Error('Failed to create user');
        userId = created.id;
      }
      await tx.execute(
        sql`select set_config('app.tenant_id', ${tenantId}, true),
                   set_config('app.user_id', ${userId}, true)`,
      );

      // Claiming the invitation first makes concurrent accepts fail cleanly.
      const [claimed] = await tx
        .update(invitations)
        .set({ acceptedAt: sql`now()` })
        .where(
          and(
            eq(invitations.tenantId, tenantId),
            eq(invitations.id, invitation.id),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
          ),
        )
        .returning({ id: invitations.id });
      if (!claimed) throw notFound('Invitation not found or expired');

      const [already] = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .where(and(eq(memberships.tenantId, tenantId), eq(memberships.userId, userId)))
        .limit(1);
      if (already) throw conflict('already_member', 'You are already a member');

      const [membership] = await tx
        .insert(memberships)
        .values({ tenantId, userId, roleId: invitation.role_id })
        .returning({ id: memberships.id });
      if (!membership) throw new Error('Failed to create membership');

      if (invitation.location_ids.length > 0) {
        // Locations deleted since the invitation was sent are skipped.
        const stillThere = await tx
          .select({ id: locations.id })
          .from(locations)
          .where(
            and(eq(locations.tenantId, tenantId), inArray(locations.id, invitation.location_ids)),
          );
        if (stillThere.length > 0) {
          await tx
            .insert(userLocationScopes)
            .values(
              stillThere.map((l) => ({ tenantId, membershipId: membership.id, locationId: l.id })),
            );
        }
      }

      await writeAudit(tx, req.auditContext, {
        tenantId,
        actorUserId: userId,
        action: 'invitation.accepted',
        entityType: 'membership',
        entityId: membership.id,
        metadata: { invitationId: invitation.id, newAccount: !existing },
      });

      const session = await createSession(tx, env, {
        userId,
        tenantId,
        ip: req.auditContext.ip,
        userAgent: req.auditContext.userAgent,
      });
      return { userId, session };
    });

    setSessionCookie(res, env, session.token, session.expiresAt);
    res.status(201).json(await buildMe(db, userId, tenantId));
  });

  return router;
}

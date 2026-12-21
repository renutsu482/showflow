/**
 * Platform admin CLI: creates a tenant with its system roles and invites the
 * first owner by email.
 *
 *   pnpm --filter @showflow/api tenant:create --name "Küchenstudio Weber" \
 *     --slug kuechenstudio-weber --owner-email owner@example.com [--locale de]
 */
import { parseArgs } from 'node:util';

import { emailSchema, localeSchema } from '@showflow/shared';

import { parseEnv } from '../env.js';
import { createLogger } from '../lib/logger.js';
import { createConsoleMailer, createSmtpMailer } from '../mail/mailer.js';
import { createInvitation, invitationUrl, sendInvitationEmail } from '../modules/invitations.js';
import { provisionTenant } from '../tenants/provision.js';
import { openOwnerDb, runCli } from './shared.js';

runCli(async () => {
  const { values } = parseArgs({
    options: {
      name: { type: 'string' },
      slug: { type: 'string' },
      'owner-email': { type: 'string' },
      locale: { type: 'string', default: 'de' },
    },
    strict: true,
  });
  if (!values.name || !values.slug || !values['owner-email']) {
    throw new Error(
      'Usage: tenant:create --name <name> --slug <slug> --owner-email <email> [--locale de|en]',
    );
  }
  const email = emailSchema.parse(values['owner-email']);
  const locale = localeSchema.parse(values.locale);

  const env = parseEnv();
  const logger = createLogger({ level: 'info' });
  const owner = openOwnerDb();
  try {
    const result = await owner.db.transaction(async (tx) => {
      const { tenant, roles } = await provisionTenant(tx, {
        name: values.name as string,
        slug: values.slug as string,
      });
      const invite = await createInvitation(tx, {
        tenantId: tenant.id,
        email,
        roleId: roles.owner.id,
        locationIds: [],
        locale,
        invitedByUserId: null,
        ttlDays: env.INVITATION_TTL_DAYS,
      });
      return { tenant, invite };
    });

    const url = invitationUrl(env, result.invite.token);
    const mailer =
      env.MAIL_TRANSPORT === 'console'
        ? createConsoleMailer(logger)
        : createSmtpMailer({
            from: env.MAIL_FROM,
            host: env.SMTP_HOST,
            port: env.SMTP_PORT,
            secure: env.SMTP_SECURE,
            user: env.SMTP_USER,
            password: env.SMTP_PASSWORD,
          });
    try {
      await sendInvitationEmail(mailer, {
        to: email,
        locale,
        tenantName: result.tenant.name,
        inviterName: null,
        url,
        expiresAt: result.invite.invitation.expiresAt,
      });
      console.log(`Invitation email sent to ${email}.`);
    } catch (err) {
      console.error(`Could not send the invitation email: ${(err as Error).message}`);
    }

    console.log(
      `Tenant created: ${result.tenant.name} (${result.tenant.slug}, ${result.tenant.id})`,
    );
    console.log(`Owner invitation link (valid ${env.INVITATION_TTL_DAYS} days):\n${url}`);
  } finally {
    await owner.close();
  }
});

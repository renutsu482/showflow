import { z } from 'zod';

import { hasAccess, type Permissions } from './permissions.js';

/** Names that only exist in a local network. The API checks the resolved address as well. */
const LOCAL_NAME = /\.(localhost|local|internal|lan)$/;

/** Plain https on the standard port to a public name, without credentials in the address. */
const webhookUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .pipe(z.url({ protocol: /^https$/ }))
  .transform((value, ctx) => {
    const url = new URL(value);
    if (url.username || url.password || url.port) {
      ctx.addIssue({ code: 'custom', message: 'Credentials and ports are not allowed' });
      return z.NEVER;
    }
    // A public name has a dot and a last part with letters; that leaves out IP addresses.
    if (!/\.[a-z][a-z0-9-]*$/.test(url.hostname) || LOCAL_NAME.test(url.hostname)) {
      ctx.addIssue({ code: 'custom', message: 'The host must be a public name' });
      return z.NEVER;
    }
    return url.href;
  });

const nameSchema = z.string().trim().min(1).max(100);

export const webhookBodySchema = z.object({
  name: nameSchema,
  url: webhookUrlSchema,
  active: z.boolean().default(true),
});
export type WebhookBody = z.infer<typeof webhookBodySchema>;

export const updateWebhookBodySchema = z.object({
  name: nameSchema.optional(),
  url: webhookUrlSchema.optional(),
  active: z.boolean().optional(),
});

/**
 * A webhook sends every request of a form with full contact data, so only roles that may
 * see all of that can manage webhooks.
 */
export function canManageWebhooks(role: {
  permissions: Permissions;
  piiAccess: boolean;
  locationScoped: boolean;
}): boolean {
  return (
    hasAccess(role.permissions, 'forms', 'edit') &&
    hasAccess(role.permissions, 'leads', 'view') &&
    role.piiAccess &&
    !role.locationScoped
  );
}

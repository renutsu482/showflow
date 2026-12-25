import { z } from 'zod';

import { hasAccess, type Permissions } from './permissions.js';
import { uuidSchema } from './schemas.js';

/** Follow-ups show customers of requests, so a role needs both modules. */
export function canSeeFollowUps(role: { permissions: Permissions }): boolean {
  return (
    hasAccess(role.permissions, 'followups', 'view') && hasAccess(role.permissions, 'leads', 'view')
  );
}

const fields = {
  dueOn: z.iso.date(),
  dueTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .nullable()
    .optional(),
  note: z.string().trim().max(2000).nullable().optional(),
  assigneeUserId: uuidSchema.nullable().optional(),
};

export const followUpBodySchema = z.object({
  leadId: uuidSchema,
  ...fields,
});
export type FollowUpBody = z.input<typeof followUpBodySchema>;

export const updateFollowUpBodySchema = z
  .object({ ...fields, dueOn: fields.dueOn.optional(), status: z.literal('done').optional() })
  .refine((b) => Object.values(b).some((v) => v !== undefined), { message: 'Nothing to update' });
export type UpdateFollowUpBody = z.input<typeof updateFollowUpBodySchema>;

export const followUpsQuerySchema = z.object({
  locationId: uuidSchema.optional(),
  /** `none`: nobody is responsible, or the person may no longer see the request. */
  assignee: z.union([z.enum(['me', 'none']), uuidSchema]).optional(),
});

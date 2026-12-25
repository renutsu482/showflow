import { z } from 'zod';

import { storable } from './intake.js';
import { hasAccess, type Permissions } from './permissions.js';
import { uuidSchema } from './schemas.js';

/** What the import found out about a sale: its request, none, or a case a user decides. */
export const SALE_MATCH_STATUSES = ['matched', 'unmatched', 'review'] as const;
export type SaleMatchStatus = (typeof SALE_MATCH_STATUSES)[number];

/** By which contact data of the request a sale was matched, or that a user decided. */
export const SALE_MATCHED_BY = ['email', 'phone', 'both', 'user'] as const;
export type SaleMatchedBy = (typeof SALE_MATCHED_BY)[number];

export const MAX_IMPORT_ROWS = 5000;
/** A request counts for a sale at most this long after it was received. */
export const SALE_MATCH_MONTHS = 12;

/** Compared only, so anything that is no address simply matches nothing. */
const contact = (max: number) =>
  z
    .string()
    .transform(storable)
    .pipe(z.string().trim().max(max))
    .nullish()
    .transform((value) => value || null);

export const saleRowSchema = z.object({
  orderNo: z.string().transform(storable).pipe(z.string().trim().min(1).max(100)),
  /** Net amount in euro cents. */
  amountCents: z.number().int().min(0).max(1_000_000_000),
  /** Day of the sale (Europe/Berlin). */
  soldOn: z.iso.date(),
  /** The order was cancelled (Storno). Left out: as known before, new sales are not. */
  cancelled: z.boolean().optional(),
  /** Email and phone are used for matching and then forgotten. */
  email: contact(254).transform((value) => value?.toLowerCase() ?? null),
  phone: contact(50),
});
export type SaleRow = z.infer<typeof saleRowSchema>;

/** A user's decision about a sale in review; null: none of the requests. */
export const reviewSaleBodySchema = z.object({ leadId: uuidSchema.nullable() });

/** Importing compares contact data with the requests of all branches. */
export function canImportSales(role: {
  permissions: Permissions;
  piiAccess: boolean;
  locationScoped: boolean;
}): boolean {
  return hasAccess(role.permissions, 'leads', 'edit') && role.piiAccess && !role.locationScoped;
}

export const saleImportBodySchema = z.object({
  fileName: z
    .string()
    .transform(storable)
    .pipe(z.string().trim().max(200))
    .nullish()
    .transform((value) => value || null),
  rows: z.array(saleRowSchema).min(1).max(MAX_IMPORT_ROWS),
});
export type SaleImportBody = z.input<typeof saleImportBodySchema>;

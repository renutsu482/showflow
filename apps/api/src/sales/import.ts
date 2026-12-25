import { createHash, randomBytes } from 'node:crypto';

import type { SaleRow } from '@showflow/shared';
import { and, desc, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import type { Transaction } from '../db/client.js';
import {
  leadEvents,
  leads,
  locations,
  saleImports,
  sales,
  salesKeys,
  type SaleChange,
  type SaleImportCounts,
  type SaleValues,
} from '../db/schema.js';
import { closeFollowUps, reopenFollowUp } from '../leads/follow-ups.js';
import { conflict, notFound } from '../lib/errors.js';
import { toE164 } from '../widget/intake.js';
import { matchSale, matchWindow, type Candidate } from './match.js';

const CHUNK = 500;

export interface SalesActor {
  tenantId: string;
  userId: string | null;
}

type Sale = typeof sales.$inferSelect;

const values = (sale: SaleValues): SaleValues => ({
  amountCents: sale.amountCents,
  soldOn: sale.soldOn,
  cancelled: sale.cancelled,
  leadId: sale.leadId,
  matchStatus: sale.matchStatus,
  matchedBy: sale.matchedBy,
  candidateLeadIds: sale.candidateLeadIds,
});

const same = (a: SaleValues, b: SaleValues) =>
  JSON.stringify(values(a)) === JSON.stringify(values(b));

/** The request that counts as sold because of this sale. */
const soldLead = (sale: SaleValues | null) => (sale && !sale.cancelled ? sale.leadId : null);

function chunks<T>(items: T[]): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) result.push(items.slice(i, i + CHUNK));
  return result;
}

const erasedRef = (salt: string, orderNo: string) =>
  `sha256:${createHash('sha256').update(`${salt}\n${orderNo}`).digest('hex')}`;

/** Locks the tenant's sales until the transaction ends and returns its salt. */
export async function lockSales(tx: Transaction, tenantId: string): Promise<string> {
  await tx
    .insert(salesKeys)
    .values({ tenantId, salt: randomBytes(32).toString('hex') })
    .onConflictDoNothing();
  const [key] = await tx
    .select({ salt: salesKeys.salt })
    .from(salesKeys)
    .where(eq(salesKeys.tenantId, tenantId))
    .for('update');
  if (!key) throw new Error('Failed to create the sales key');
  return key.salt;
}

/** Finds the requests of a buyer; loads those of all rows at once. */
async function candidateFinder(tx: Transaction, tenantId: string, rows: SaleRow[]) {
  // A local number does not say its country: read it in every country the business has a
  // branch in. A number with "+" comes out the same each time.
  const branches = await tx
    .selectDistinct({ country: locations.country })
    .from(locations)
    .where(eq(locations.tenantId, tenantId));
  const countries = new Set(['DE', ...branches.map((b) => b.country)]);
  const phones = new Map(
    rows.flatMap((r) => {
      if (!r.phone) return [];
      const numbers = [...countries].map((country) => toE164(r.phone!, country));
      return [[r.phone, [...new Set(numbers.filter((n) => n !== null))]] as const];
    }),
  );
  const emailList = [...new Set(rows.flatMap((r) => (r.email ? [r.email] : [])))];
  const phoneList = [...new Set([...phones.values()].flat())];
  const byEmail = new Map<string, Candidate[]>();
  const byPhone = new Map<string, Candidate[]>();

  if (emailList.length > 0 || phoneList.length > 0) {
    const days = rows.map((r) => r.soldOn).sort();
    const original = alias(leads, 'original');
    const found = await tx
      .select({
        id: leads.id,
        originalId: leads.duplicateOfLeadId,
        createdAt: leads.createdAt,
        email: leads.email,
        phone: leads.phone,
      })
      .from(leads)
      .leftJoin(original, eq(original.id, leads.duplicateOfLeadId))
      .where(
        and(
          eq(leads.tenantId, tenantId),
          isNull(leads.anonymizedAt),
          isNull(original.anonymizedAt),
          gte(leads.createdAt, matchWindow(days[0]!).from),
          lt(leads.createdAt, matchWindow(days.at(-1)!).until),
          or(
            emailList.length > 0 ? inArray(leads.email, emailList) : undefined,
            phoneList.length > 0 ? inArray(leads.phone, phoneList) : undefined,
          ),
        ),
      );
    for (const lead of found) {
      byEmail.set(lead.email, [...(byEmail.get(lead.email) ?? []), lead]);
      byPhone.set(lead.phone, [...(byPhone.get(lead.phone) ?? []), lead]);
    }
  }

  return (row: SaleRow) => {
    const { from, until } = matchWindow(row.soldOn);
    const inTime = (list: Candidate[] | undefined) =>
      (list ?? []).filter((c) => c.createdAt >= from && c.createdAt < until);
    const numbers = (row.phone && phones.get(row.phone)) || [];
    return matchSale(
      inTime(row.email ? byEmail.get(row.email) : undefined),
      inTime(numbers.flatMap((n) => byPhone.get(n) ?? [])),
    );
  };
}

/**
 * Moves requests to "sale" when they got a valid sale, and back when they lost their last one.
 * `undone` is the import that is taken back: a status a user set by hand then stays.
 */
async function settleLeads(
  tx: Transaction,
  actor: SalesActor,
  changes: Array<{ before: string | null; after: string | null }>,
  undone?: string,
): Promise<void> {
  const gained = new Set(
    changes.flatMap((c) => (c.after && c.after !== c.before ? [c.after] : [])),
  );
  const lost = new Set(
    changes.flatMap((c) => (c.before && c.before !== c.after ? [c.before] : [])),
  );
  const ids = [...new Set([...gained, ...lost])].sort();
  if (ids.length === 0) return;

  const stillSold = new Set(
    (
      await tx
        .selectDistinct({ leadId: sales.leadId })
        .from(sales)
        .where(
          and(
            eq(sales.tenantId, actor.tenantId),
            eq(sales.cancelled, false),
            inArray(sales.leadId, ids),
          ),
        )
    ).map((row) => row.leadId),
  );
  const rows = await tx
    .select({ id: leads.id, status: leads.status })
    .from(leads)
    .where(and(eq(leads.tenantId, actor.tenantId), inArray(leads.id, ids)))
    .orderBy(leads.id)
    .for('update');

  const events: Array<typeof leadEvents.$inferInsert> = [];
  const move = (leadId: string, from: string, to: string) =>
    events.push({
      tenantId: actor.tenantId,
      leadId,
      type: 'sale_import',
      actorUserId: actor.userId,
      data: { from, to },
    });

  const toSale = rows.filter((r) => stillSold.has(r.id) && gained.has(r.id) && r.status !== 'sale');
  for (const lead of toSale) move(lead.id, lead.status, 'sale');
  for (const part of chunks(toSale.map((r) => r.id))) {
    await closeFollowUps(tx, actor.tenantId, part);
    await tx.update(leads).set({ status: 'sale' }).where(inArray(leads.id, part));
  }

  for (const lead of rows.filter((r) => !stillSold.has(r.id) && r.status === 'sale')) {
    const [last] = await tx
      .select({ type: leadEvents.type, data: leadEvents.data })
      .from(leadEvents)
      .where(and(eq(leadEvents.leadId, lead.id), sql`${leadEvents.data} ->> 'to' = 'sale'`))
      .orderBy(desc(leadEvents.createdAt))
      .limit(1);
    if (!last || (undone && last.type !== 'sale_import')) continue;
    const back = last.data.from as typeof lead.status;
    move(lead.id, 'sale', back);
    await tx.update(leads).set({ status: back }).where(eq(leads.id, lead.id));
    if (back !== 'cancelled') await reopenFollowUp(tx, actor.tenantId, lead.id);
  }
  for (const part of chunks(events)) await tx.insert(leadEvents).values(part);
}

/** Stores sales and matches them to requests. Rows with a known order number update it. */
export async function importSales(
  tx: Transaction,
  actor: SalesActor,
  rows: SaleRow[],
  fileName: string | null,
  source: 'csv' | 'webhook' = 'csv',
): Promise<{ id: string | null; counts: SaleImportCounts }> {
  const { tenantId } = actor;
  const salt = await lockSales(tx, tenantId);
  // The last row of an order wins.
  const byOrder = new Map(rows.map((row) => [row.orderNo, row]));
  const hashes = new Map([...byOrder.keys()].map((no) => [no, erasedRef(salt, no)]));

  const known = new Map<string, Sale>();
  for (const part of chunks([...hashes].flat())) {
    const found = await tx
      .select()
      .from(sales)
      .where(and(eq(sales.tenantId, tenantId), inArray(sales.orderRef, part)));
    for (const sale of found) known.set(sale.orderRef, sale);
  }

  const findMatch = await candidateFinder(tx, tenantId, [...byOrder.values()]);
  const counts: SaleImportCounts = {
    total: byOrder.size,
    created: 0,
    updated: 0,
    matched: 0,
    unmatched: 0,
    review: 0,
    cancelled: 0,
  };
  const writes: Array<{ orderRef: string; erased: boolean } & SaleValues> = [];
  const before = new Map<string, Sale>();

  for (const [orderNo, row] of byOrder) {
    const sale = known.get(orderNo) ?? known.get(hashes.get(orderNo)!);
    const next: SaleValues = {
      amountCents: row.amountCents,
      soldOn: row.soldOn,
      cancelled: row.cancelled ?? sale?.cancelled ?? false,
      leadId: sale?.leadId ?? null,
      matchStatus: sale?.matchStatus ?? 'unmatched',
      matchedBy: sale?.matchedBy ?? null,
      candidateLeadIds: sale?.candidateLeadIds ?? [],
    };
    // A row without contact data cannot say more about the buyer than what is known.
    const settled =
      sale &&
      (sale.erased || sale.leadId || sale.matchedBy === 'user' || (!row.email && !row.phone));
    if (!settled) {
      const match = findMatch(row);
      next.matchStatus = match.status;
      next.leadId = match.status === 'matched' ? match.leadId : null;
      next.matchedBy = match.status === 'matched' ? match.matchedBy : null;
      next.candidateLeadIds = match.status === 'review' ? match.candidates : [];
    }
    counts[next.matchStatus]++;
    if (next.cancelled) counts.cancelled++;
    if (sale && same(sale, next)) continue;
    counts[sale ? 'updated' : 'created']++;
    if (sale) before.set(sale.id, sale);
    writes.push({
      orderRef: sale?.orderRef ?? orderNo,
      erased: sale?.erased ?? false,
      ...next,
    });
  }

  // An automation may send the same sales again and again; that is no history entry.
  if (source === 'webhook' && writes.length === 0) return { id: null, counts };

  const [created] = await tx
    .insert(saleImports)
    .values({ tenantId, createdByUserId: actor.userId, fileName, source, counts })
    .returning({ id: saleImports.id });
  if (!created) throw new Error('Failed to create the import');

  const changes: SaleChange[] = [];
  const moved: Array<{ before: string | null; after: string | null }> = [];
  for (const part of chunks(writes)) {
    const written = await tx
      .insert(sales)
      .values(part.map((w) => ({ ...w, tenantId, importId: created.id })))
      .onConflictDoUpdate({
        target: [sales.tenantId, sales.orderRef],
        set: {
          amountCents: sql`excluded.amount_cents`,
          soldOn: sql`excluded.sold_on`,
          cancelled: sql`excluded.cancelled`,
          leadId: sql`excluded.lead_id`,
          matchStatus: sql`excluded.match_status`,
          matchedBy: sql`excluded.matched_by`,
          candidateLeadIds: sql`excluded.candidate_lead_ids`,
          importId: sql`excluded.import_id`,
          updatedAt: new Date(),
        },
      })
      .returning();
    for (const sale of written) {
      const old = before.get(sale.id) ?? null;
      changes.push({
        saleId: sale.id,
        before: old && values(old),
        importId: old?.importId ?? null,
      });
      moved.push({ before: soldLead(old), after: soldLead(sale) });
    }
  }
  if (changes.length > 0) {
    await tx.update(saleImports).set({ changes }).where(eq(saleImports.id, created.id));
  }
  await settleLeads(tx, actor, moved);
  return { id: created.id, counts };
}

/** Takes the newest import back. What a later change wrote since then stays. */
export async function undoImport(tx: Transaction, actor: SalesActor, id: string) {
  const { tenantId } = actor;
  await lockSales(tx, tenantId);
  const [target] = await tx
    .select()
    .from(saleImports)
    .where(and(eq(saleImports.tenantId, tenantId), eq(saleImports.id, id)));
  if (!target) throw notFound();
  const [latest] = await tx
    .select({ id: saleImports.id })
    .from(saleImports)
    .where(and(eq(saleImports.tenantId, tenantId), isNull(saleImports.undoneAt)))
    .orderBy(desc(saleImports.number))
    .limit(1);
  if (latest?.id !== id) {
    throw conflict('not_latest_import', 'Only the newest import can be undone');
  }

  const current = new Map(
    (
      await tx
        .select()
        .from(sales)
        .where(and(eq(sales.tenantId, tenantId), eq(sales.importId, id)))
    ).map((sale) => [sale.id, sale]),
  );
  const moved: Array<{ before: string | null; after: string | null }> = [];
  const added: string[] = [];
  for (const change of target.changes) {
    const sale = current.get(change.saleId);
    if (!sale) continue;
    if (!change.before) {
      moved.push({ before: soldLead(sale), after: null });
      added.push(sale.id);
      continue;
    }
    // What a user decided after this import stays.
    const decided = sale.matchedBy === 'user' && change.before.matchedBy !== 'user';
    const restored: SaleValues = decided
      ? {
          ...values(sale),
          amountCents: change.before.amountCents,
          soldOn: change.before.soldOn,
          cancelled: change.before.cancelled,
        }
      : change.before;
    moved.push({ before: soldLead(sale), after: soldLead(restored) });
    await tx
      .update(sales)
      .set({ ...restored, importId: change.importId })
      .where(eq(sales.id, sale.id));
  }
  for (const part of chunks(added)) await tx.delete(sales).where(inArray(sales.id, part));
  await tx
    .update(saleImports)
    .set({ undoneAt: new Date(), changes: [] })
    .where(eq(saleImports.id, id));
  await settleLeads(tx, actor, moved, id);
  return target;
}

/** A user decides which request a sale in review belongs to, or that it has none. */
export async function reviewSale(
  tx: Transaction,
  actor: SalesActor,
  id: string,
  leadId: string | null,
): Promise<void> {
  await lockSales(tx, actor.tenantId);
  const [sale] = await tx
    .select()
    .from(sales)
    .where(and(eq(sales.tenantId, actor.tenantId), eq(sales.id, id)));
  if (!sale) throw notFound();
  if (sale.matchStatus !== 'review') throw conflict('already_reviewed', 'Already reviewed');
  if (leadId) {
    // An undo can bring back a candidate that was erased meanwhile.
    const [lead] = sale.candidateLeadIds.includes(leadId)
      ? await tx
          .select({ id: leads.id })
          .from(leads)
          .where(
            and(
              eq(leads.tenantId, actor.tenantId),
              eq(leads.id, leadId),
              isNull(leads.anonymizedAt),
            ),
          )
      : [];
    if (!lead) throw notFound('Request not found');
  }
  await tx
    .update(sales)
    .set({
      leadId,
      matchStatus: leadId ? 'matched' : 'unmatched',
      matchedBy: 'user',
      candidateLeadIds: [],
    })
    .where(eq(sales.id, id));
  await settleLeads(tx, actor, [{ before: null, after: sale.cancelled ? null : leadId }]);
}

/**
 * Part of erasing a customer: the amounts stay for statistics, the order numbers become
 * salted hashes. A later import still recognizes them.
 */
export async function eraseSales(tx: Transaction, tenantId: string, leadId: string) {
  const salt = await lockSales(tx, tenantId);
  const own = await tx
    .select({ id: sales.id, orderRef: sales.orderRef })
    .from(sales)
    .where(and(eq(sales.tenantId, tenantId), eq(sales.leadId, leadId), eq(sales.erased, false)));
  for (const sale of own) {
    await tx
      .update(sales)
      .set({ orderRef: erasedRef(salt, sale.orderRef), erased: true })
      .where(eq(sales.id, sale.id));
  }
  await tx
    .update(sales)
    .set({
      candidateLeadIds: sql`array_remove(${sales.candidateLeadIds}, ${leadId}::uuid)`,
      matchStatus: sql`case when cardinality(${sales.candidateLeadIds}) > 1 then 'review' else 'unmatched' end`,
    })
    .where(
      and(eq(sales.tenantId, tenantId), sql`${leadId}::uuid = any(${sales.candidateLeadIds})`),
    );
}

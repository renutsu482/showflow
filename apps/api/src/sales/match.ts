import { SALE_MATCH_MONTHS, type SaleMatchedBy } from '@showflow/shared';

import { zonedTime } from '../notify/time.js';

const TIME_ZONE = 'Europe/Berlin';

/** A request with the email or phone of the buyer. */
export interface Candidate {
  id: string;
  /** Set for a repeated request: the overview counts only the original. */
  originalId: string | null;
  createdAt: Date;
}

export type SaleMatch =
  | { status: 'unmatched' }
  | { status: 'matched'; leadId: string; matchedBy: Exclude<SaleMatchedBy, 'user'> }
  | { status: 'review'; candidates: string[] };

/**
 * The request a sale belongs to: the oldest one of the customer (first touch). When email and
 * phone lead to different customers, a user has to decide.
 */
export function matchSale(byEmail: Candidate[], byPhone: Candidate[]): SaleMatch {
  const counted = (c: Candidate) => c.originalId ?? c.id;
  const oldestFirst = [...byEmail, ...byPhone].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
  );
  const ids = [...new Set(oldestFirst.map(counted))];
  if (ids.length === 0) return { status: 'unmatched' };

  const phoneIds = new Set(byPhone.map(counted));
  if (byEmail.length > 0 && byPhone.length > 0) {
    return byEmail.some((c) => phoneIds.has(counted(c)))
      ? { status: 'matched', leadId: ids[0]!, matchedBy: 'both' }
      : { status: 'review', candidates: ids };
  }
  return {
    status: 'matched',
    leadId: ids[0]!,
    matchedBy: byEmail.length > 0 ? 'email' : 'phone',
  };
}

/** When a request must have been received to count for a sale; `until` is exclusive. */
export function matchWindow(soldOn: string): { from: Date; until: Date } {
  const [year, month, day] = soldOn.split('-').map(Number) as [number, number, number];
  // Day 0 of the next month is the last of this one: 29 February becomes the 28th.
  const lastDay = new Date(Date.UTC(year, month - SALE_MATCH_MONTHS, 0)).getUTCDate();
  return {
    from: zonedTime(year, month - SALE_MATCH_MONTHS, Math.min(day, lastDay), 0, 0, TIME_ZONE),
    until: zonedTime(year, month, day + 1, 0, 0, TIME_ZONE),
  };
}

import { parseAmount, parseDay, type SaleRow } from '@showflow/shared';

export const COLUMN_FIELDS = ['orderNo', 'amount', 'soldOn', 'email', 'phone', 'status'] as const;
export type ColumnField = (typeof COLUMN_FIELDS)[number];
export const REQUIRED_FIELDS: readonly ColumnField[] = ['orderNo', 'amount', 'soldOn'];

/** The heading of the file that holds each value. */
export type Columns = Record<ColumnField, string | null>;

export interface RowProblem {
  /** Line as a spreadsheet shows it. shortcut: empty lines are not counted, when users miss them. */
  line: number;
  orderNo: string;
  reason: 'orderNo' | 'soldOn' | 'amount' | 'negative';
}

const HEADINGS: Record<ColumnField, RegExp> = {
  orderNo: /^(bestell|auftrags?|beleg|rechnungs?|order)[\s_-]*(nr|nummer|no|number|id)\b|^order$/i,
  // Only a net amount: a gross one would be wrong without anyone noticing.
  amount: /netto|\bnet\b/i,
  soldOn: /datum|\bdate\b/i,
  email: /e-?mail/i,
  phone: /telefon|phone|mobil|handy|^tel\b/i,
  status: /status|storno/i,
};

const CANCELLED = /^(storno|storniert|cancell?ed)$/i;
/** In a column that only says whether an order was cancelled, a plain yes means it was. */
const YES = /^(ja|j|yes|y|x|1|true|wahr)$/i;

export function guessColumns(headings: string[], last: Partial<Columns> | null): Columns {
  return Object.fromEntries(
    COLUMN_FIELDS.map((field) => {
      const chosen = last?.[field];
      const found =
        chosen && headings.includes(chosen)
          ? chosen
          : headings.find((heading) => HEADINGS[field].test(heading));
      return [field, found ?? null];
    }),
  ) as Columns;
}

/** Turns the lines of a file into sales; only the chosen columns leave the browser. */
export function readRows(table: string[][], columns: Columns) {
  const [headings = [], ...lines] = table;
  const index = Object.fromEntries(
    COLUMN_FIELDS.map((field) => [field, headings.indexOf(columns[field] ?? '\0')]),
  ) as Record<ColumnField, number>;

  const rows: SaleRow[] = [];
  const problems: RowProblem[] = [];
  const seen = new Map<string, number>();
  const yesNo = /storno|cancel/i.test(columns.status ?? '');
  lines.forEach((line, i) => {
    const cell = (field: ColumnField) => line[index[field]] ?? '';
    const orderNo = cell('orderNo');
    const amountCents = parseAmount(cell('amount'));
    const soldOn = parseDay(cell('soldOn'));
    const problem = (reason: RowProblem['reason']) =>
      problems.push({ line: i + 2, orderNo: orderNo.slice(0, 100), reason });

    if (!orderNo || orderNo.length > 100) return problem('orderNo');
    if (!soldOn) return problem('soldOn');
    if (amountCents === null || amountCents > 1_000_000_000) return problem('amount');
    if (amountCents < 0) return problem('negative');
    seen.set(orderNo, (seen.get(orderNo) ?? 0) + 1);
    rows.push({
      orderNo,
      amountCents,
      soldOn,
      // Without a status column the file says nothing: a cancelled sale stays cancelled.
      cancelled: columns.status
        ? CANCELLED.test(cell('status').trim()) || (yesNo && YES.test(cell('status').trim()))
        : undefined,
      email: contact(cell('email'), 254),
      phone: contact(cell('phone'), 50),
    });
  });
  return { rows, problems, repeated: [...seen.values()].filter((n) => n > 1).length };
}

/** Longer texts are no address and would make the API refuse the whole file. */
const contact = (value: string, max: number) => (value && value.length <= max ? value : null);

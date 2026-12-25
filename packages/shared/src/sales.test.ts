import { describe, expect, it } from 'vitest';

import { MAX_IMPORT_ROWS, saleImportBodySchema } from './sales.js';

const ROW = { orderNo: ' A-1001 ', amountCents: 849900, soldOn: '2026-12-21' };
const parse = (row: object) => saleImportBodySchema.safeParse({ rows: [row] });

describe('sales import body', () => {
  it('fills in what a file may leave out', () => {
    expect(parse({ ...ROW, email: ' Anna@Kunde.example ', phone: '' }).data).toEqual({
      fileName: null,
      rows: [
        {
          orderNo: 'A-1001',
          amountCents: 849900,
          soldOn: '2026-12-21',
          cancelled: false,
          email: 'anna@kunde.example',
          phone: null,
        },
      ],
    });
  });

  it('refuses rows that cannot be counted', () => {
    for (const row of [
      { ...ROW, orderNo: ' ' },
      { ...ROW, amountCents: -1 },
      { ...ROW, amountCents: 10.5 },
      { ...ROW, soldOn: '2026-02-31' },
    ]) {
      expect(parse(row).success).toBe(false);
    }
    expect(saleImportBodySchema.safeParse({ rows: [] }).success).toBe(false);
    const rows = Array.from({ length: MAX_IMPORT_ROWS + 1 }, () => ROW);
    expect(saleImportBodySchema.safeParse({ rows }).success).toBe(false);
  });

  it('drops columns it does not know', () => {
    expect(parse({ ...ROW, name: 'Anna Schmidt' }).data?.rows[0]).not.toHaveProperty('name');
  });
});

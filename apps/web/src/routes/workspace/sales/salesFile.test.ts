import { describe, expect, it } from 'vitest';

import { guessColumns, readRows } from './salesFile';

const HEADINGS = ['Kunde', 'Auftrags-Nr.', 'Datum', 'Netto', 'E-Mail', 'Telefon', 'Status'];
const COLUMNS = guessColumns(HEADINGS, null);

describe('guessing the columns', () => {
  it('finds them by common headings', () => {
    expect(COLUMNS).toEqual({
      orderNo: 'Auftrags-Nr.',
      amount: 'Netto',
      soldOn: 'Datum',
      email: 'E-Mail',
      phone: 'Telefon',
      status: 'Status',
    });
    expect(guessColumns(['Bestellnummer', 'Nettobetrag', 'Verkaufsdatum'], null)).toMatchObject({
      orderNo: 'Bestellnummer',
      amount: 'Nettobetrag',
      soldOn: 'Verkaufsdatum',
      email: null,
    });
  });

  it('does not take a gross amount for a net one', () => {
    expect(guessColumns(['Brutto', 'Betrag brutto'], null).amount).toBeNull();
  });

  it('prefers what was chosen last time, if the file still has it', () => {
    const last = { ...COLUMNS, amount: 'Summe', email: 'Weg' };
    expect(guessColumns([...HEADINGS, 'Summe'], last)).toMatchObject({
      amount: 'Summe',
      email: 'E-Mail',
    });
  });
});

describe('reading the rows', () => {
  const read = (...rows: string[][]) => readRows([HEADINGS, ...rows], COLUMNS);

  it('sends only the chosen columns', () => {
    expect(
      read(['Anna Schmidt', 'A-1', '21.12.2026', '8.499,00', 'anna@kunde.example', '', 'Storno']),
    ).toEqual({
      rows: [
        {
          orderNo: 'A-1',
          amountCents: 849900,
          soldOn: '2026-12-21',
          cancelled: true,
          email: 'anna@kunde.example',
          phone: null,
        },
      ],
      problems: [],
      repeated: 0,
    });
  });

  it('lists the rows it cannot use', () => {
    const { rows, problems } = read(
      ['', '', '21.12.2026', '5', '', '', ''],
      ['', 'A-2', '31.02.2026', '5', '', '', ''],
      ['', 'A-3', '21.12.2026', 'viel', '', '', ''],
      ['', 'A-4', '21.12.2026', '-5,00', '', '', ''],
      ['', 'A-5', '21.12.2026', '5', '', '', 'bezahlt'],
    );
    expect(rows.map((r) => [r.orderNo, r.cancelled])).toEqual([['A-5', false]]);
    expect(problems).toEqual([
      { line: 2, orderNo: '', reason: 'orderNo' },
      { line: 3, orderNo: 'A-2', reason: 'soldOn' },
      { line: 4, orderNo: 'A-3', reason: 'amount' },
      { line: 5, orderNo: 'A-4', reason: 'negative' },
    ]);
  });

  it('counts order numbers that come more than once', () => {
    const row = (no: string) => ['', no, '21.12.2026', '5', '', '', ''];
    expect(read(row('A-1'), row('A-1'), row('A-1'), row('A-2')).repeated).toBe(1);
  });
});

describe('cancelled orders', () => {
  const read = (heading: string | null, value: string) => {
    const headings = ['Order', 'Datum', 'Netto', ...(heading ? [heading] : [])];
    const table = [headings, ['A-1', '21.12.2026', '5', value]];
    return readRows(table, guessColumns(headings, null)).rows[0]!.cancelled;
  };

  it('takes yes for cancelled in a column headed "Storno" only', () => {
    for (const yes of ['Ja', 'x', '1', 'true', 'storniert']) expect(read('Storno', yes)).toBe(true);
    expect(read('Storno', 'Nein')).toBe(false);
    expect(read('Status', '1')).toBe(false);
  });

  it('says nothing about it without a status column', () => {
    expect(read(null, '')).toBeUndefined();
  });
});

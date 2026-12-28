import { describe, expect, it } from 'vitest';

import { decodeCsv, parseAmount, parseCsv, parseDay, toCsv } from './csv.js';

describe('reading a CSV file', () => {
  it('finds the separator itself', () => {
    expect(parseCsv('Nr;Betrag\r\nA-1;1.234,56\r\n')).toEqual([
      ['Nr', 'Betrag'],
      ['A-1', '1.234,56'],
    ]);
    expect(parseCsv('Nr,Betrag\nA-1,"1,234.56"')).toEqual([
      ['Nr', 'Betrag'],
      ['A-1', '1,234.56'],
    ]);
    expect(parseCsv('Nr\tBetrag\nA-1\t5')[1]).toEqual(['A-1', '5']);
    // Commas in a quoted heading do not count.
    expect(parseCsv('"Name, Vorname, Titel";Nr\nx;1')[0]).toEqual(['Name, Vorname, Titel', 'Nr']);
  });

  it('keeps separators, quotes and line breaks inside quotes', () => {
    expect(parseCsv('a;b\n"x;y";"sagt ""ja""\nund geht"\n')).toEqual([
      ['a', 'b'],
      ['x;y', 'sagt "ja"\nund geht'],
    ]);
  });

  it('skips empty lines and keeps empty cells', () => {
    expect(parseCsv('a;b\n\n;\n1;\n')).toEqual([
      ['a', 'b'],
      ['1', ''],
    ]);
    expect(parseCsv('')).toEqual([]);
  });

  it('reads UTF-8 with and without a mark, and Windows-1252', () => {
    expect(decodeCsv(new Uint8Array([0xef, 0xbb, 0xbf, 0x4b, 0xc3, 0xbc]))).toBe('Kü');
    expect(decodeCsv(new TextEncoder().encode('Küche €'))).toBe('Küche €');
    expect(decodeCsv(new Uint8Array([0x4b, 0xfc, 0x20, 0x80]))).toBe('Kü €');
  });
});

describe('amounts in cents', () => {
  it.each([
    ['1.234,56', 123456],
    ['1,234.56', 123456],
    ['1234.5', 123450],
    ['1234,5', 123450],
    ['1234', 123400],
    ['1.234', 123400],
    ['1.234.567', 123456700],
    ['12 €', 1200],
    ['EUR 1 234,00', 123400],
    ["1'234.50", 123450],
    ['-12,00', -1200],
    ['12,00-', -1200],
    ['0', 0],
    ['19,99', 1999],
  ])('reads %s', (text, cents) => {
    expect(parseAmount(text)).toBe(cents);
  });

  it.each(['', 'abc', '1,2,3', '12.34.5', '1,234.567,8', '10 $', '1e5'])('refuses "%s"', (text) => {
    expect(parseAmount(text)).toBeNull();
  });
});

describe('days', () => {
  it.each([
    ['21.12.2026', '2026-12-21'],
    ['1.2.2026', '2026-02-01'],
    ['21.12.26', '2026-12-21'],
    ['2026-12-21', '2026-12-21'],
    ['21.12.2026 14:30', '2026-12-21'],
    ['2026-12-21T14:30:00', '2026-12-21'],
  ])('reads %s', (text, day) => {
    expect(parseDay(text)).toBe(day);
  });

  it.each(['', '31.02.2026', '12/21/2026', '2026-13-01', 'gestern'])('refuses "%s"', (text) => {
    expect(parseDay(text)).toBeNull();
  });
});

describe('toCsv', () => {
  it('writes German numbers, quotes what needs it and defuses formulas', () => {
    expect(
      toCsv([
        ['a;b', 'say "hi"', null],
        [1234.5, -3, 0.125],
        ['=1+1', ' @x', '-5', '120212345678901234'],
      ]),
    ).toBe(
      '\uFEFF"a;b";"say ""hi""";\r\n1.234,5;-3;0,13\r\n\'=1+1;\' @x;\'-5;\'120212345678901234\r\n',
    );
  });
});

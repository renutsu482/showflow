/** Reads the CSV files that German shop and ERP systems export. */

/** UTF-8, or Windows-1252 as older Excel versions write it. */
export function decodeCsv(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** The character that separates the headings, outside of quotes. */
function separatorOf(text: string): string {
  const counts = new Map([
    [';', 0],
    [',', 0],
    ['\t', 0],
  ]);
  let quoted = false;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    else if (quoted) continue;
    else if (char === '\n') break;
    else if (counts.has(char)) counts.set(char, counts.get(char)! + 1);
  }
  return [...counts].reduce((best, next) => (next[1] > best[1] ? next : best))[0];
}

/** Rows of cells; rows without any content are left out. */
export function parseCsv(text: string): string[][] {
  const separator = separatorOf(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;

  const endRow = () => {
    row.push(cell.trim());
    if (row.some(Boolean)) rows.push(row);
    row = [];
    cell = '';
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (char === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (char === separator) {
      row.push(cell.trim());
      cell = '';
    } else if (char === '\n') endRow();
    else cell += char;
  }
  endRow();
  return rows;
}

/**
 * An amount in cents. The last separator is the decimal one, unless exactly three digits
 * follow and it is the only kind: "1.234" is a thousand in a German file.
 */
export function parseAmount(text: string): number | null {
  let value = text.replace(/€|EUR/gi, '').replace(/[\s'’]/g, '');
  const negative = /^[-−]|[-−]$/.test(value);
  value = value.replace(/^[-−+]|[-−]$/g, '');

  const thousands = /^\d{1,3}([.,])\d{3}(?:\1\d{3})*(?:(?!\1)[.,](\d{1,2}))?$/.exec(value);
  const plain = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(value);
  const decimals = thousands ? thousands[2] : plain?.[2];
  if (!thousands && !plain) return null;

  const whole = decimals ? value.slice(0, -decimals.length - 1) : value;
  const cents = Number(whole.replace(/[.,]/g, '')) * 100 + Number((decimals ?? '').padEnd(2, '0'));
  return negative && cents > 0 ? -cents : cents;
}

/** An ISO day from "21.12.2026", "21.12.26" or "2026-12-21"; a time after it is ignored. */
export function parseDay(text: string): string | null {
  const value = text.trim().replace(/[T ]\d{1,2}:\d{2}.*$/, '');
  const german = /^(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})$/.exec(value);
  const day = german
    ? `${german[3]!.padStart(4, '20')}-${german[2]!.padStart(2, '0')}-${german[1]!.padStart(2, '0')}`
    : value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(day) ? day : null;
}

const csvNumber = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });

/**
 * A file that a German Excel opens by double click: semicolons, a byte order mark, 1.234,56.
 * Text that a spreadsheet would run as a formula gets an apostrophe in front, and so do long
 * numbers in text: Excel keeps only 15 digits, which would damage the ids of campaigns.
 */
export function toCsv(rows: Array<Array<string | number | null>>): string {
  const cell = (value: string | number | null) => {
    if (value === null) return '';
    if (typeof value === 'number') return csvNumber.format(value);
    const safe = /^\s*[=+\-@\t\r]|^\d{12,}$/.test(value) ? `'${value}` : value;
    return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return `\uFEFF${rows.map((row) => row.map(cell).join(';')).join('\r\n')}\r\n`;
}

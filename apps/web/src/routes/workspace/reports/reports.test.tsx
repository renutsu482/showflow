import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Report, ReportGroupRow, ReportNumbers } from '@showflow/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { downloadFile } from '../../../lib/download';
import { LOCATIONS, makeMe, mockApi, ok, renderApp } from '../../../test/utils';
import { overviewRange } from '../overview/filters';
import { axisTicks, isoWeek } from './format';

vi.mock('../../../lib/download', () => ({ downloadFile: vi.fn() }));

const euro = (amount: number) => ({ amount, currency: 'EUR' });
const numbers = (requests: number, sales: number, amount: number | null): ReportNumbers => ({
  requests,
  appointments: sales,
  visited: sales,
  sales,
  closeRate: requests > 0 ? sales / requests : null,
  revenue: amount === null ? null : euro(amount),
});
const group = (
  row: Partial<ReportGroupRow> & { name: string | null },
  n: ReportNumbers,
): ReportGroupRow => ({ other: false, channel: null, channelType: null, ...row, ...n });

const REPORT: Report = {
  range: { from: '2026-01-01', to: '2026-12-28' },
  interval: 'month',
  totals: numbers(12, 3, 4500.5),
  timeline: [
    { start: '2026-11-01', ...numbers(4, 1, 1500) },
    { start: '2026-12-01', ...numbers(8, 2, 3000.5) },
  ],
  groups: {
    campaign: [
      group({ name: null }, numbers(7, 0, 0)),
      group({ name: '=herbst', channel: 'google', channelType: 'paid' }, numbers(5, 3, 4500.5)),
    ],
    channel: [
      group({ name: 'google', channel: 'google', channelType: 'paid' }, numbers(12, 3, 4500.5)),
    ],
    branch: [group({ name: 'Hamburg' }, numbers(12, 3, 4500.5))],
    interest: [group({ name: null, other: true }, numbers(12, 3, 4500.5))],
  },
};

function mock(report: Report = REPORT) {
  return mockApi({
    'GET /auth/me': ok(makeMe('marketing')),
    'GET /locations': ok({ locations: LOCATIONS }),
    'GET /reports': ok(report),
  });
}

describe('reports', () => {
  beforeEach(() => vi.mocked(downloadFile).mockClear());

  it('shows twelve months over time and by campaign', async () => {
    const { calls } = mock();
    renderApp('/reports');

    const timeline = await screen.findByRole('table', { name: 'Entwicklung als Tabelle' });
    const rows = within(timeline).getAllByRole('row');
    expect(rows[1]).toHaveTextContent('11.2026');
    expect(rows[2]).toHaveTextContent('3.000,50');
    expect(rows[3]).toHaveTextContent('Gesamt');
    const campaigns = screen.getByRole('table', { name: 'Kampagne' });
    expect(within(campaigns).getAllByRole('row')[1]).toHaveTextContent('Ohne Kampagne');

    const { from, to } = overviewRange({ period: '12m', from: '', to: '' });
    expect(calls.map((c) => c.path)).toContain(`/reports?from=${from}&to=${to}&interval=month`);
  });

  it('sorts, groups and divides, and keeps it all in the URL', async () => {
    const { calls } = mock();
    const user = userEvent.setup();
    const { router } = renderApp('/reports?type=paid');

    await user.click(await screen.findByRole('button', { name: 'Filiale', pressed: false }));
    expect(screen.getByRole('table', { name: 'Filiale' })).toHaveTextContent('Hamburg');
    await user.click(screen.getByRole('button', { name: 'Wochen' }));
    await waitFor(() => expect(calls.at(-1)!.path).toMatch(/channelType=paid&interval=week$/));
    await user.click(screen.getByRole('button', { name: 'Interesse' }));
    expect(screen.getByRole('table', { name: 'Interesse' })).toHaveTextContent('Sonstiges');

    // Changing a filter keeps the view.
    await user.click(screen.getByRole('button', { name: /Letzte 12 Monate/ }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Letzter Monat' }));
    const params = new URLSearchParams(router.state.location.search);
    expect(Object.fromEntries(params)).toEqual({
      type: 'paid',
      period: 'lastMonth',
      by: 'interest',
      interval: 'week',
    });
  });

  it('downloads the table as sorted, for a German Excel and without formulas', async () => {
    mock();
    const user = userEvent.setup();
    renderApp('/reports');

    await user.click(await screen.findByRole('button', { name: /nach Verkäufe/ }));
    await user.click(screen.getByRole('button', { name: '„Kampagne“ als CSV herunterladen' }));
    const [name, , content] = vi.mocked(downloadFile).mock.calls[0]!;
    expect(name).toBe('showflow-campaign-2026-01-01-2026-12-28.csv');
    expect(content.split('\r\n')).toEqual([
      '\uFEFFKampagne;Kanal;Typ;Anfragen;Termine;Besuche;Verkäufe;Abschlussquote (%);Umsatz netto (EUR)',
      "'=herbst;google;Bezahlt;5;3;3;3;60;4.500,5",
      'Ohne Kampagne;;;7;0;0;0;0;0',
      '',
    ]);
  });

  it('has no revenue before the first sale, also when the link asks for it', async () => {
    const none = (row: ReportNumbers) => ({ ...row, revenue: null });
    mock({
      ...REPORT,
      totals: none(REPORT.totals),
      timeline: REPORT.timeline.map((r) => ({ ...r, revenue: null })),
    });
    renderApp('/reports?measure=revenue');
    expect(await screen.findByRole('button', { name: 'Anfragen', pressed: true })).toBeVisible();
    expect(screen.queryByText('Umsatz (netto)')).toBeNull();
  });

  it('keeps all weeks for paper and offers them on screen', async () => {
    const weeks = Array.from({ length: 20 }, (_, i) => ({
      start: new Date(Date.UTC(2026, 7, 3 + i * 7)).toISOString().slice(0, 10),
      ...numbers(1, 0, 0),
    }));
    mock({ ...REPORT, interval: 'week', timeline: weeks });
    const user = userEvent.setup();
    // A period of the overview that this page does not offer.
    renderApp('/reports?interval=week&period=7d');
    const table = await screen.findByRole('table', { name: 'Entwicklung als Tabelle' });
    expect(table.querySelectorAll('tbody tr')).toHaveLength(21);
    expect(screen.getByRole('button', { name: /Letzte 12 Monate/ })).toBeVisible();
    const more = screen.getByRole('button', { name: 'Alle 20 Zeilen anzeigen' });
    await user.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
  });

  it('says so when there are no requests', async () => {
    mock({ ...REPORT, totals: numbers(0, 0, null) });
    renderApp('/reports?type=direct');
    expect(await screen.findByText('Keine Anfragen')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Filter zurücksetzen' })).toBeVisible();
  });
});

describe('report helpers', () => {
  it('numbers weeks as in German calendars', () => {
    expect(isoWeek('2026-12-28')).toBe(53);
    expect(isoWeek('2027-01-04')).toBe(1);
    expect(isoWeek('2025-12-29')).toBe(1);
  });

  it('picks round axis values that reach the highest one', () => {
    expect(axisTicks(0)).toEqual([0, 1]);
    expect(axisTicks(3)).toEqual([0, 1, 2, 3]);
    expect(axisTicks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(axisTicks(31_939)).toEqual([0, 10_000, 20_000, 30_000, 40_000]);
  });

  it('starts twelve months at the first of a month and stays within the limit', () => {
    const range = (now: string) =>
      overviewRange({ period: '12m', from: '', to: '' }, new Date(`${now}T12:00:00Z`));
    expect(range('2026-12-31')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
    expect(range('2026-01-15').from).toBe('2025-02-01');
    expect(range('2028-02-29').from).toBe('2027-03-01');
  });
});

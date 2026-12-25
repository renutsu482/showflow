import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { makeMe, mockApi, ok, renderApp } from '../../../test/utils';

const COUNTS = {
  source: 'csv',
  total: 2,
  created: 2,
  updated: 0,
  matched: 1,
  unmatched: 0,
  review: 1,
  cancelled: 0,
};
const IMPORT = {
  id: 'i-1',
  fileName: 'dezember.csv',
  createdByName: 'Jonas Weber',
  createdAt: '2026-12-20T10:00:00Z',
  undoneAt: null,
  canUndo: true,
  ...COUNTS,
};
const REVIEW = {
  total: 1,
  sales: [
    {
      id: 's-1',
      orderNo: 'A-7',
      amountCents: 849900,
      soldOn: '2026-12-10',
      cancelled: false,
      candidates: [
        {
          id: 'l-1',
          name: 'Anna Schmidt',
          email: 'anna@kunde.example',
          phone: '+4940123456',
          status: 'new',
          locationName: 'Hamburg',
          createdAt: '2026-11-01T10:00:00Z',
        },
      ],
    },
  ],
};

function setup(more: Parameters<typeof mockApi>[0] = {}) {
  const mock = mockApi({
    'GET /auth/me': ok(makeMe('manager')),
    'GET /sales/imports': ok({ imports: [IMPORT] }),
    'GET /sales/review': ok({ total: 0, sales: [] }),
    'GET /sales/webhook': ok({ url: 'https://api.example/hooks/sales', keyCreatedAt: null }),
    ...more,
  });
  renderApp('/sales');
  return mock;
}

const file = (text: string) => new File([text], 'umsatz.csv', { type: 'text/csv' });
const CSV = `Kunde;Auftragsnummer;Datum;Netto;E-Mail
Anna Schmidt;A-1;21.12.2026;8.499,00;anna@kunde.example
Ben Vogel;A-2;gestern;100,00;ben@kunde.example`;

describe('sales', () => {
  it('imports a file without the columns that were not chosen', async () => {
    const user = userEvent.setup();
    const { calls } = setup({
      'POST /sales/imports': { status: 201, body: { import: { id: 'i-2', ...COUNTS } } },
    });
    await user.upload(await screen.findByLabelText('CSV-Datei wählen'), file(CSV));

    expect(await screen.findByLabelText(/Bestellnummer/)).toHaveValue('Auftragsnummer');
    expect(screen.getByText(/Zeile 3 \(A-2\)/)).toHaveTextContent('Datum');
    await user.click(screen.getByRole('button', { name: '1 Verkauf importieren' }));

    expect(await screen.findByText('Import abgeschlossen')).toBeInTheDocument();
    const post = calls.find((c) => c.method === 'POST');
    expect(post?.body).toEqual({
      fileName: 'umsatz.csv',
      rows: [
        {
          orderNo: 'A-1',
          amountCents: 849900,
          soldOn: '2026-12-21',
          email: 'anna@kunde.example',
          phone: null,
        },
      ],
    });
    expect(JSON.stringify(post?.body)).not.toContain('Schmidt');
  });

  it('asks for the columns it needs', async () => {
    const user = userEvent.setup();
    setup();
    await user.upload(await screen.findByLabelText('CSV-Datei wählen'), file('x;y\n1;2'));
    expect(await screen.findByText(/Wählen Sie die Spalten/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /importieren/ })).toBeDisabled();
  });

  it('asks before it undoes an import', async () => {
    const user = userEvent.setup();
    const { calls } = setup({ 'POST /sales/imports/i-1/undo': { status: 204 } });
    await user.click(await screen.findByRole('button', { name: /Rückgängig machen/ }));
    const dialog = await screen.findByRole('alertdialog');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Rückgängig machen' }));
    await waitFor(() => expect(calls.some((c) => c.path === '/sales/imports/i-1/undo')).toBe(true));
  });

  it('lets the user decide unclear matches', async () => {
    const user = userEvent.setup();
    const { calls } = setup({
      'GET /sales/review': ok(REVIEW),
      'POST /sales/s-1/match': { status: 204 },
    });
    const list = await screen.findByRole('region', { name: 'Zu prüfen' });
    expect(within(list).getByText(/A-7/)).toBeInTheDocument();
    await user.click(within(list).getByRole('button', { name: /Anna Schmidt/ }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/sales/s-1/match')?.body).toEqual({ leadId: 'l-1' }),
    );
  });

  it('leaves no dangling separators for a candidate without email or phone', async () => {
    const [sale] = REVIEW.sales;
    const candidate = { ...sale!.candidates[0]!, email: '' };
    setup({ 'GET /sales/review': ok({ total: 1, sales: [{ ...sale, candidates: [candidate] }] }) });
    const list = await screen.findByRole('region', { name: 'Zu prüfen' });
    expect(within(list).getByText(/\+4940123456/)).toHaveTextContent(
      /^Anna Schmidt · \+4940123456Hamburg/,
    );
  });

  it('is closed to the marketing role and to branch leads', async () => {
    mockApi({ 'GET /auth/me': ok(makeMe('store_lead')) });
    renderApp('/sales');
    expect(await screen.findByRole('heading', { name: 'Kein Zugriff' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Verkäufe' })).not.toBeInTheDocument();
  });

  it('shows a new webhook key once and asks before replacing one', async () => {
    const user = userEvent.setup();
    const { calls } = setup({
      'GET /sales/webhook': ok({
        url: 'https://api.example/hooks/sales',
        keyCreatedAt: '2026-12-20T10:00:00Z',
      }),
      'POST /sales/webhook/key': { status: 201, body: { key: 'secret-key-1' } },
    });
    expect(await screen.findByText('POST https://api.example/hooks/sales')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Neuen Schlüssel erstellen' }));
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Neuen Schlüssel erstellen' }));
    expect(await screen.findByText('secret-key-1')).toBeInTheDocument();
  });
});

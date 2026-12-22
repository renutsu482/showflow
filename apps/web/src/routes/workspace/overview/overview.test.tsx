import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Overview } from '@showflow/shared';
import { describe, expect, it } from 'vitest';

import { LOCATION_IDS, LOCATIONS, makeMe, mockApi, ok, renderApp } from '../../../test/utils';
import { overviewRange, parseOverviewFilters, writeOverviewFilters } from './filters';

const totals = {
  requests: 40,
  appointments: 20,
  visited: 12,
  sales: 5,
  closeRate: 0.125,
  responseMinutes: 12,
};

const OVERVIEW: Overview = {
  range: {
    from: '2026-11-23',
    to: '2026-12-22',
    previousFrom: '2026-10-24',
    previousTo: '2026-11-22',
  },
  activeHours: { fromHour: 8, toHour: 20 },
  kpis: {
    ...totals,
    openUnacknowledged: 3,
    revenue: null,
    previous: { ...totals, requests: 32, closeRate: 0.1, responseMinutes: 15 },
  },
  funnel: [
    { stage: 'requests', total: 40, byType: { paid: 20, organic: 12, direct: 8 } },
    { stage: 'appointments', total: 20, byType: { paid: 12, organic: 5, direct: 3 } },
    { stage: 'visited', total: 12, byType: { paid: 7, organic: 3, direct: 2 } },
    { stage: 'sales', total: 5, byType: { paid: 3, organic: 1, direct: 1 } },
  ],
  channels: [
    {
      channel: 'google',
      channelType: 'paid',
      requests: 20,
      appointments: 12,
      visited: 7,
      sales: 3,
      revenue: null,
    },
  ],
  branches: [
    {
      locationId: LOCATION_IDS.hamburg,
      name: 'Hamburg',
      requests: 25,
      appointments: 14,
      visited: 8,
      sales: 4,
      responseMinutes: 75,
      acknowledgedInTimeRate: 0.8,
      escalated: 2,
      revenue: null,
    },
  ],
  recent: [
    {
      id: 'lead-anna',
      name: 'A. S.',
      status: 'new',
      locationName: 'Hamburg',
      channel: 'google',
      channelType: 'paid',
      preferredDate: null,
      timeWindow: null,
      duplicateOfLeadId: null,
      acknowledgedAt: null,
      escalatedAt: null,
      createdAt: '2026-12-21T09:30:00Z',
    },
  ],
};

describe('overview dashboard', () => {
  it('shows KPIs with change, funnel, channels, branches and recent requests', async () => {
    mockApi({
      'GET /auth/me': ok(makeMe('marketing')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /overview': ok(OVERVIEW),
    });
    const user = userEvent.setup();
    renderApp('/overview');

    const requests = (await screen.findByText('Anfragen', { selector: 'dt' })).parentElement!;
    expect(requests).toHaveTextContent('40');
    expect(requests).toHaveTextContent('+25 %');
    const closeRate = screen.getByText('Abschlussquote', { selector: 'dt' }).parentElement!;
    expect(closeRate).toHaveTextContent('12,5 %');
    expect(closeRate).toHaveTextContent('+2,5 PP');
    const response = screen.getByText('Reaktionszeit (Geschäftszeiten)', {
      selector: 'dt',
    }).parentElement!;
    expect(response).toHaveTextContent('12 Min.');
    expect(response).toHaveTextContent('Median');
    // Faster than before is good news.
    expect(within(response).getByText(/−20 %|-20 %/)).toHaveAttribute('data-tone', 'up');
    // No revenue until sales are imported.
    expect(screen.queryByText('Umsatz aus Anfragen')).toBeNull();
    expect(screen.getByText(/gezählt nur in den Geschäftszeiten \(08–20 Uhr/)).toBeInTheDocument();

    // The cohort note is reachable from the close rate and the funnel.
    await user.click(screen.getByRole('button', { name: 'Hinweis: Abschlussquote' }));
    expect(screen.getAllByText(/Gezählt wird nach dem Eingangsdatum/)).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Hinweis: Funnel' })).toBeInTheDocument();

    const funnel = screen.getByRole('region', { name: 'Funnel' });
    const stages = within(funnel).getAllByRole('listitem');
    expect(stages[1]).toHaveTextContent('Termine');
    expect(stages[1]).toHaveTextContent('50 %');
    expect(stages[1]).toHaveTextContent('Bezahlt: 12, Organisch: 5, Direkt: 3');

    const branches = screen.getByRole('region', { name: 'Filialen' });
    const hamburg = within(branches).getByRole('row', { name: /Hamburg/ });
    expect(hamburg).toHaveTextContent('1 Std. 15 Min.');
    expect(hamburg).toHaveTextContent('80 %');

    // Marketing has no access to leads: names are masked and rows do not open.
    const recent = screen.getByRole('region', { name: 'Neueste Anfragen' });
    expect(within(recent).getByText('A. S.')).toBeInTheDocument();
  });

  it('keeps filters in the URL and filters by a clicked channel', async () => {
    const { calls } = mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /overview': ok(OVERVIEW),
    });
    const user = userEvent.setup();
    const { router } = renderApp('/overview?period=7d');

    await screen.findByRole('region', { name: 'Kanäle' });
    const first = calls.find((c) => c.path.startsWith('/overview'))!;
    const days =
      (Date.parse(new URLSearchParams(first.path.split('?')[1]).get('to')!) -
        Date.parse(new URLSearchParams(first.path.split('?')[1]).get('from')!)) /
      86_400_000;
    expect(days).toBe(6);

    await user.click(
      within(screen.getByRole('region', { name: 'Kanäle' })).getByRole('row', { name: /google/ }),
    );
    await waitFor(() => expect(router.state.location.search).toContain('channel=google'));
    await waitFor(() => expect(calls.some((c) => c.path.includes('channel=google'))).toBe(true));
    expect(screen.getByText('Kanal: google')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Typ/ }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Bezahlt' }));
    await waitFor(() => expect(calls.some((c) => c.path.includes('channelType=paid'))).toBe(true));

    // Owners may open a recent request.
    await user.click(
      within(screen.getByRole('region', { name: 'Neueste Anfragen' })).getByRole('row', {
        name: /A\. S\./,
      }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe('/leads'));
    expect(router.state.location.search).toBe('?lead=lead-anna');
  });
});

describe('overview filters', () => {
  const now = new Date('2026-12-22T10:00:00Z');

  it('turns periods into German days', () => {
    expect(overviewRange({ period: '30d', from: '', to: '' }, now)).toEqual({
      from: '2026-11-23',
      to: '2026-12-22',
    });
    expect(overviewRange({ period: 'month', from: '', to: '' }, now)).toEqual({
      from: '2026-12-01',
      to: '2026-12-22',
    });
    expect(overviewRange({ period: 'lastMonth', from: '', to: '' }, now)).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
    });
  });

  it('round-trips through the URL and drops broken custom periods', () => {
    const filters = parseOverviewFilters(
      new URLSearchParams(
        'period=custom&from=2026-12-01&to=2026-12-07&type=paid,nope&location=a,b',
      ),
    );
    expect(filters).toEqual({
      period: 'custom',
      from: '2026-12-01',
      to: '2026-12-07',
      locationId: ['a', 'b'],
      channelType: ['paid'],
      channel: '',
    });
    expect(writeOverviewFilters(filters).toString()).toBe(
      'period=custom&from=2026-12-01&to=2026-12-07&location=a%2Cb&type=paid',
    );
    expect(parseOverviewFilters(new URLSearchParams('period=custom&from=2026-12-09')).period).toBe(
      '30d',
    );
  });
});

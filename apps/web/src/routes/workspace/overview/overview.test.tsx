import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Overview } from '@showflow/shared';
import { describe, expect, it } from 'vitest';

import { LOCATION_IDS, LOCATIONS, makeMe, mockApi, ok, renderApp } from '../../../test/utils';
import { addDays, fromLocal, isoDay } from '../../../lib/zoned';
import { apiSearch, parseFilters } from '../leads/filters';
import { leadsPath, overviewRange, parseOverviewFilters, writeOverviewFilters } from './filters';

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
      preferredTime: null,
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
    const response = screen.getByText('Reaktionszeit', { selector: 'dt' }).parentElement!;
    expect(response).toHaveTextContent('12 Min.');
    expect(response).toHaveTextContent('Median, Geschäftszeiten');
    // Faster than before is good news.
    const faster = within(response).getByText(/−20 %|-20 %/);
    expect(faster).toHaveAttribute('data-tone', 'up');
    // Not by colour alone.
    expect(faster).toHaveTextContent('besser, gegenüber dem Zeitraum davor');
    // What still needs an answer comes right after the request count; marketing gets no link.
    const terms = screen.getAllByRole('term').map((dt) => dt.textContent);
    expect(terms.slice(0, 2)).toEqual(['Anfragen', 'Offen, nicht bestätigt']);
    expect(screen.queryByRole('link', { name: '3' })).toBeNull();
    // No revenue until sales are imported.
    expect(screen.queryByText('Umsatz aus Anfragen (netto)')).toBeNull();
    expect(screen.getByText(/gezählt nur in den Geschäftszeiten \(08–20 Uhr/)).toHaveTextContent(
      'Veränderungen im Vergleich zu 24.10.2026 – 22.11.2026.',
    );

    // The cohort note is reachable from the close rate and the funnel.
    await user.click(screen.getByRole('button', { name: 'Hinweis: Abschlussquote' }));
    expect(screen.getAllByText(/Gezählt wird nach dem Eingangsdatum/)).toHaveLength(2);
    expect(
      screen.getByRole('button', { name: 'Hinweis: Von der Anfrage zum Verkauf' }),
    ).toBeInTheDocument();

    const funnel = screen.getByRole('region', { name: 'Von der Anfrage zum Verkauf' });
    expect(funnel).toHaveTextContent('% der vorherigen Stufe');
    const stages = within(funnel).getAllByRole('listitem');
    expect(stages[1]).toHaveTextContent('Termine');
    expect(stages[1]).toHaveTextContent('50 %');
    expect(stages[1]).toHaveTextContent('Bezahlt: 12, Organisch: 5, Direkt: 3');

    const branches = screen.getByRole('region', { name: 'Filialen' });
    const hamburg = within(branches).getByRole('row', { name: /Hamburg/ });
    expect(hamburg).toHaveTextContent('1 Std. 15 Min.');
    expect(hamburg).toHaveTextContent('80 %');
    expect(within(hamburg).getByText('2')).toHaveClass(/alarm/);

    // Marketing has no access to leads: names are masked and rows do not open.
    const recent = screen.getByRole('region', { name: 'Neueste Anfragen' });
    expect(within(recent).getByText('A. S.')).toBeInTheDocument();
  });

  it('lists what waits today, without the follow-ups of others', async () => {
    const today = isoDay(new Date(), 'Europe/Berlin');
    const followUp = { ...OVERVIEW.recent[0], leadId: 'l1', dueOn: today, dueTime: null };
    const appointment = {
      id: 'a1',
      leadId: 'l2',
      name: 'Cara Lang',
      status: 'scheduled',
      startsAt: fromLocal(addDays(today, 3), '10:00', 'America/New_York').toISOString(),
      timezone: 'America/New_York',
      locationName: 'Hamburg',
      rescheduleRequestedAt: '2026-12-20T09:00:00Z',
    };
    mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /overview': ok(OVERVIEW),
      'GET /leads': ok({ leads: OVERVIEW.recent, total: 7, page: 1, pageSize: 4 }),
      'GET /appointments': ok({ appointments: [appointment] }),
      'GET /follow-ups': ok({
        today,
        total: 3,
        assignees: [],
        followUps: [
          { ...followUp, id: 'f1', name: 'Mine', assigneeUserId: 'u-jonas' },
          { ...followUp, id: 'f2', name: 'Other', assigneeUserId: 'u-lars' },
          { ...followUp, id: 'f3', name: 'Later', assigneeUserId: null, dueOn: addDays(today, 1) },
        ],
      }),
    });
    renderApp('/overview');

    const todo = await screen.findByRole('region', { name: 'Heute zu tun' });
    expect(await within(todo).findByRole('link', { name: /Mine/ })).toHaveAttribute(
      'href',
      '/leads?lead=l1',
    );
    expect(within(todo).queryByText('Other')).toBeNull();
    expect(within(todo).queryByText('Later')).toBeNull();
    expect(within(todo).getByText('7')).toBeInTheDocument();
    // In the time of the branch, not of the office.
    expect(within(todo).getByRole('link', { name: /Cara Lang.*, 10:00/ })).toBeInTheDocument();
    // In three days, so it is a wish but not an appointment of today.
    expect(within(todo).queryByText('Termine heute')).toBeNull();
  });

  it('names the channel of staff requests in the filter chip', async () => {
    mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /overview': ok(OVERVIEW),
    });
    renderApp('/overview?channel=showroom&type=direct');
    expect(await screen.findByText('Kanal: Showroom')).toBeInTheDocument();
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

    // Several types in one go: the menu stays open.
    await user.click(screen.getByRole('button', { name: /Typ/ }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Organisch' }));
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Bezahlt' }));
    await waitFor(() => expect(router.state.location.search).toContain('type=organic%2Cpaid'));
    expect(screen.getByRole('button', { name: 'Typ: 2' })).toBeInTheDocument();
    await user.keyboard('{Escape}');

    // A channel row is one channel of one type.
    const google = within(screen.getByRole('region', { name: 'Kanäle' })).getByRole('button', {
      name: /google/,
    });
    expect(google).toHaveAttribute('aria-pressed', 'false');
    await user.click(google);
    await waitFor(() => expect(router.state.location.search).toContain('channel=google'));
    expect(router.state.location.search).toContain('type=paid');
    await waitFor(() =>
      expect(
        calls.some((c) => c.path.includes('channel=google') && c.path.includes('channelType=paid')),
      ).toBe(true),
    );
    expect(screen.getByText('Kanal: google')).toBeInTheDocument();
    await waitFor(() =>
      expect(
        within(screen.getByRole('region', { name: 'Kanäle' })).getByRole('button', {
          name: /google/,
        }),
      ).toHaveAttribute('aria-pressed', 'true'),
    );

    // Owners get through to the requests behind the numbers.
    expect(screen.getByRole('link', { name: '3' })).toHaveAttribute(
      'href',
      '/leads?ack=open&repeats=hide&type=paid&channel=google&period=7d',
    );
    expect(screen.getByRole('link', { name: 'Alle anzeigen' })).toHaveAttribute(
      'href',
      '/leads?type=paid&channel=google&period=7d',
    );

    // Owners may open a recent request.
    await user.click(
      within(screen.getByRole('region', { name: 'Neueste Anfragen' })).getByRole('row', {
        name: /A\. S\./,
      }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe('/leads'));
    expect(router.state.location.search).toBe('?lead=lead-anna');
  });

  it('sorts the channels by a clicked column', async () => {
    const small = { ...OVERVIEW.channels[0]!, channel: 'bing', requests: 4, sales: 2 };
    mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /overview': ok({ ...OVERVIEW, channels: [OVERVIEW.channels[0]!, small] }),
    });
    const user = userEvent.setup();
    renderApp('/overview');

    const section = await screen.findByRole('region', { name: 'Kanäle' });
    const first = () => within(section).getAllByRole('row')[1]!;
    expect(first()).toHaveTextContent('google');
    await user.click(
      within(section).getByRole('button', { name: 'Sortieren nach Abschlussquote' }),
    );
    expect(first()).toHaveTextContent('bing');
  });

  it('explains an empty period once and offers the way back', async () => {
    mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /overview': ok({
        ...OVERVIEW,
        kpis: { ...OVERVIEW.kpis, requests: 0, previous: { ...totals, requests: 3000 } },
        recent: [],
      }),
    });
    const user = userEvent.setup();
    const { router } = renderApp('/overview?period=7d');

    expect(await screen.findByText('Keine Anfragen')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Kanäle' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Filter zurücksetzen' }));
    await waitFor(() => expect(router.state.location.search).toBe(''));
  });

  it('does not colour a change that rounds to zero', async () => {
    mockApi({
      'GET /auth/me': ok(makeMe('owner')),
      'GET /locations': ok({ locations: LOCATIONS }),
      'GET /overview': ok({
        ...OVERVIEW,
        kpis: { ...OVERVIEW.kpis, requests: 30001, previous: { ...totals, requests: 30000 } },
      }),
    });
    renderApp('/overview');

    const requests = (await screen.findByText('Anfragen', { selector: 'dt' })).parentElement!;
    expect(within(requests).getByText(/^0 %/)).toHaveAttribute('data-tone', 'flat');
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

  it('cuts a custom period to the length the API accepts', () => {
    const filters = parseOverviewFilters(
      new URLSearchParams('period=custom&from=2020-01-01&to=2026-12-07'),
    );
    expect(filters.from).toBe('2025-12-07');
    expect(filters.to).toBe('2026-12-07');
  });

  it('links to the leads list with the same filters', () => {
    const base = parseOverviewFilters(new URLSearchParams('location=a&type=paid&channel=google'));
    expect(leadsPath(base)).toBe('/leads?location=a&type=paid&channel=google&period=30d');
    // No such preset in the leads list: the dates go along.
    const path = leadsPath({ ...base, period: 'lastMonth' }, { ack: 'open' }, now);
    expect(path).toBe(
      '/leads?ack=open&location=a&type=paid&channel=google&period=custom&from=2026-11-01&to=2026-11-30',
    );
    const leads = parseFilters(new URLSearchParams(path.split('?')[1]));
    expect(leads).toMatchObject({ open: true, channel: 'google', from: '2026-11-01' });
    const search = new URLSearchParams(apiSearch(leads, { paged: true }));
    expect(Object.fromEntries(search)).toMatchObject({
      ack: 'open',
      channel: 'google',
      from: '2026-11-01',
      to: '2026-11-30',
    });
  });
});

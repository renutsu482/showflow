import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import type { FollowUp } from '../../../api/types';
import { TIME_ZONE } from '../../../i18n/format';
import { addDays, isoDay } from '../../../lib/zoned';
import { fail, LOCATION_IDS, LOCATIONS, makeMe, mockApi, ok, renderApp } from '../../../test/utils';

const TODAY = isoDay(new Date(), TIME_ZONE);

const followUp = (name: string, dueOn: string, extra: Partial<FollowUp> = {}): FollowUp => ({
  id: `f-${name}`,
  leadId: `lead-${name}`,
  name,
  email: 'kunde@example.com',
  phone: '+4940123456',
  leadStatus: 'visited',
  locationId: LOCATION_IDS.hamburg,
  locationName: 'Hamburg',
  dueOn,
  dueTime: null,
  note: null,
  assigneeUserId: 'u-jonas',
  assigneeName: 'Jonas Weber',
  ...extra,
});

const ROWS = [
  followUp('Anna', addDays(TODAY, -2), { note: 'Angebot nachfassen' }),
  followUp('Ben', TODAY, { dueTime: '10:30' }),
  followUp('Clara', addDays(TODAY, 4), { assigneeUserId: null, assigneeName: null }),
];

const handlers = {
  'GET /auth/me': ok(makeMe('owner')),
  'GET /locations': ok({ locations: LOCATIONS }),
  'GET /follow-ups': ok({
    today: TODAY,
    total: 3,
    assignees: [{ id: 'u-lars', name: 'Lars Petersen' }],
    followUps: ROWS,
  }),
  'GET /follow-ups/due': ok({ due: 2 }),
  'GET /follow-ups/assignees': ok({
    assignees: [
      { id: 'u-jonas', name: 'Jonas Weber' },
      { id: 'u-lars', name: 'Lars Petersen' },
    ],
  }),
};

describe('follow-ups', () => {
  it('groups by day, counts in the navigation and filters', async () => {
    const { calls } = mockApi(handlers);
    const user = userEvent.setup();
    const { router } = renderApp('/followups');

    const overdue = await screen.findByRole('table', { name: 'Überfällig' });
    expect(within(overdue).getByRole('link', { name: 'Anna' })).toHaveAttribute(
      'href',
      '/leads?lead=lead-Anna',
    );
    expect(
      within(screen.getByRole('table', { name: 'Heute' })).getByText(/, 10:30$/),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('table', { name: 'Demnächst' })).getByText('Niemand'),
    ).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /Wiedervorlagen.*2 fällig/ })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Zuständig' }));
    expect(screen.getByRole('menuitemradio', { name: 'Lars Petersen' })).toBeInTheDocument();
    await user.click(screen.getByRole('menuitemradio', { name: 'Nur meine' }));
    expect(router.state.location.search).toBe('?assignee=me');
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('?assignee=me'))).toBe(true));
  });

  it('finishes one and says so when somebody else was faster', async () => {
    const { calls } = mockApi({
      ...handlers,
      'PATCH /follow-ups/f-Anna': fail(409, 'follow_up_closed'),
    });
    const user = userEvent.setup();
    renderApp('/followups');
    await user.click(
      await screen.findByRole('button', { name: 'Wiedervorlage für Anna erledigt' }),
    );
    expect(await screen.findByText(/wurde bereits geschlossen/)).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ status: 'done' });
  });

  it('postpones without sending what was not changed and asks before changes are dropped', async () => {
    const { calls } = mockApi({ ...handlers, 'PATCH /follow-ups/f-Anna': fail(500, 'x') });
    const user = userEvent.setup();
    renderApp('/followups');
    await user.click(await screen.findByRole('button', { name: 'Wiedervorlage für Anna ändern' }));
    const dialog = await screen.findByRole('dialog', { name: 'Wiedervorlage ändern' });
    await user.click(within(dialog).getByRole('button', { name: 'In 3 Tagen' }));
    await user.keyboard('{Escape}');
    const question = screen.getByRole('alertdialog', { name: 'Änderungen verwerfen?' });
    await user.click(within(question).getByRole('button', { name: 'Abbrechen' }));

    await user.click(within(dialog).getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({
        dueOn: addDays(TODAY, 3),
      }),
    );
  });

  it('is closed to roles without requests', async () => {
    mockApi({ ...handlers, 'GET /auth/me': ok(makeMe('marketing')) });
    renderApp('/followups');
    expect((await screen.findAllByText('Kein Zugriff')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('table')).toBeNull();
  });
});

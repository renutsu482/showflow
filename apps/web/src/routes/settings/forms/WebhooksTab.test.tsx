import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  DEFAULT_ACCENT,
  DEFAULT_DESIGN,
  DEFAULT_MAIL,
  DEFAULT_THANKS,
  DEFAULT_FORM_FIELDS,
  EMPTY_FORM_TEXTS,
} from '@showflow/shared';
import { describe, expect, it } from 'vitest';

import type { Webhook, WebhookDelivery, WidgetForm } from '../../../api/types';
import { makeMe, mockApi, ok, renderApp } from '../../../test/utils';

const FORM: WidgetForm = {
  id: 'f-website',
  publicKey: 'Ab3dEf6hIj9k',
  custom: false,
  name: 'Website',
  active: true,
  allowedOrigins: [],
  privacyPolicyUrl: 'https://www.kuechenstudio-weber.example/datenschutz',
  fields: DEFAULT_FORM_FIELDS,
  texts: EMPTY_FORM_TEXTS,
  accentColor: DEFAULT_ACCENT,
  design: DEFAULT_DESIGN,
  thanks: DEFAULT_THANKS,
  mail: DEFAULT_MAIL,
  createdAt: '2026-12-01T09:00:00Z',
  updatedAt: '2026-12-01T09:00:00Z',
};

const HOOK: Webhook = {
  id: 'w-crm',
  formId: FORM.id,
  name: 'CRM',
  url: 'https://hooks.example.com/t/abc',
  active: true,
  secret: 'whsec_first',
  createdAt: '2026-12-20T09:00:00Z',
  updatedAt: '2026-12-20T09:00:00Z',
  lastDelivery: null,
};

const delivery = (overrides: Partial<WebhookDelivery>): WebhookDelivery => ({
  id: 'd-1',
  leadId: null,
  status: 'sent',
  attempts: 1,
  nextAttemptAt: new Date().toISOString(),
  responseStatus: 200,
  lastError: null,
  createdAt: new Date().toISOString(),
  finishedAt: '2026-12-22T09:00:01Z',
  ...overrides,
});

async function open(
  options: {
    me?: ReturnType<typeof makeMe>;
    hooks?: Webhook[];
    deliveries?: WebhookDelivery[];
  } = {},
) {
  let hooks = options.hooks ?? [HOOK];
  const deliveries = options.deliveries ?? [];
  const { calls } = mockApi({
    'GET /auth/me': ok(options.me ?? makeMe('owner')),
    'GET /forms': ok({ forms: [FORM], embed: { scriptUrl: 'https://api.showflow.example/w.js' } }),
    'GET /forms/f-website/webhooks': () =>
      ok({
        webhooks: hooks.map((w) => ({ ...w, lastDelivery: deliveries[0] ?? w.lastDelivery })),
      }),
    'POST /forms/f-website/webhooks': (body) => {
      const webhook = { ...HOOK, ...(body as object) };
      hooks = [webhook];
      return { status: 201, body: { webhook } };
    },
    'PATCH /webhooks/w-crm': (body) => {
      const webhook = { ...hooks[0]!, ...(body as object) };
      hooks = [webhook];
      return ok({ webhook });
    },
    'DELETE /webhooks/w-crm': () => {
      hooks = [];
      return { status: 204 };
    },
    'POST /webhooks/w-crm/rotate-secret': () => {
      const webhook = { ...HOOK, secret: 'whsec_second' };
      hooks = [webhook];
      return ok({ webhook });
    },
    'POST /webhooks/w-crm/test': () => {
      deliveries.unshift(
        delivery({ status: 'queued', attempts: 0, responseStatus: null, finishedAt: null }),
      );
      return { status: 202, body: { deliveryId: 'd-1' } };
    },
    'GET /webhooks/w-crm/deliveries': () => ok({ deliveries: [...deliveries] }),
  });
  const user = userEvent.setup();
  renderApp('/settings/forms/f-website');
  await user.click(await screen.findByRole('tab', { name: 'Verknüpfungen' }));
  const count = (call: string) => calls.filter((c) => `${c.method} ${c.path}` === call).length;
  return { user, calls, count, deliveries };
}

const drawer = () => screen.findByRole('dialog');

describe('webhooks tab', () => {
  it('adds a webhook and shows its secret', async () => {
    const { user, calls } = await open({ hooks: [] });
    expect(screen.getByText(/überträgt personenbezogene Daten/)).toBeInTheDocument();
    await user.click((await screen.findAllByRole('button', { name: 'Webhook anlegen' }))[0]!);
    let panel = await drawer();
    await user.type(within(panel).getByLabelText(/^Name/), 'CRM');
    await user.type(within(panel).getByLabelText(/^Adresse/), 'http://hooks.example.com');
    await user.click(within(panel).getByRole('button', { name: 'Speichern' }));
    expect(within(panel).getByText(/Adresse mit https:\/\/ und Domainnamen/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    await user.clear(within(panel).getByLabelText(/^Adresse/));
    await user.type(within(panel).getByLabelText(/^Adresse/), HOOK.url);
    await user.click(within(panel).getByRole('button', { name: 'Speichern' }));
    // The drawer stays open for the next steps: copy the secret, send a test.
    const show = await screen.findByRole('button', { name: 'Anzeigen' });
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      name: 'CRM',
      url: HOOK.url,
      active: true,
    });
    expect(screen.queryByText('whsec_first')).not.toBeInTheDocument();
    await user.click(show);
    panel = await drawer();
    expect(within(panel).getByText('whsec_first')).toBeInTheDocument();
  });

  it('sends a test and shows the result', async () => {
    const { user, deliveries } = await open();
    await user.click(await screen.findByRole('row', { name: /CRM/ }));
    const panel = await drawer();
    await user.click(await within(panel).findByRole('button', { name: 'Test senden' }));
    expect(await within(panel).findByText('Wird gesendet')).toBeInTheDocument();
    deliveries[0] = delivery({ status: 'sent', responseStatus: 204 });
    expect(
      await within(panel).findByText('Zugestellt', undefined, { timeout: 3500 }),
    ).toBeInTheDocument();
    // The list behind the drawer follows.
    await user.click(within(panel).getAllByRole('button', { name: 'Schließen' })[0]!);
    const row = screen.getByRole('row', { name: /CRM/ });
    expect(
      await within(row).findByText('Zugestellt', undefined, { timeout: 3500 }),
    ).toBeInTheDocument();
  }, 10_000);

  it('says after the first failure that another attempt follows', async () => {
    const waiting = delivery({ status: 'queued', lastError: 'http_500', responseStatus: 500 });
    const { user } = await open({ deliveries: [waiting] });
    const row = await screen.findByRole('row', { name: /CRM/ });
    expect(within(row).getByText('Neuer Versuch folgt')).toBeInTheDocument();
    await user.click(row);
    const panel = await drawer();
    expect(await within(panel).findByText('Neuer Versuch folgt')).toBeInTheDocument();
  });

  it('sends only the changed settings', async () => {
    const { user, calls } = await open();
    await user.click(await screen.findByRole('row', { name: /CRM/ }));
    const panel = await drawer();
    await user.type(within(panel).getByLabelText(/^Name/), ' neu');
    await user.click(within(panel).getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ name: 'CRM neu' }),
    );
  });

  it('explains failed deliveries in words', async () => {
    const failed = { status: 'failed' as const, responseStatus: null };
    const { user } = await open({
      hooks: [{ ...HOOK, lastDelivery: delivery({ ...failed, lastError: 'timeout' }) }],
      deliveries: [
        delivery({ ...failed, id: 'd-1', lastError: 'timeout' }),
        delivery({ ...failed, id: 'd-2', lastError: 'blocked_address' }),
        delivery({ id: 'd-3', status: 'failed', responseStatus: 500, lastError: 'http_500' }),
        delivery({ id: 'd-4', status: 'failed', responseStatus: 302, lastError: 'http_302' }),
      ],
    });
    const row = await screen.findByRole('row', { name: /CRM/ });
    expect(within(row).getByText('Fehlgeschlagen')).toBeInTheDocument();
    await user.click(row);
    const panel = await drawer();
    expect(await within(panel).findByText(/nicht rechtzeitig geantwortet/)).toBeInTheDocument();
    expect(within(panel).getByText(/nicht öffentlich erreichbar/)).toBeInTheDocument();
    expect(within(panel).getByText(/mit Status 500 geantwortet/)).toBeInTheDocument();
    expect(within(panel).getByText(/Weiterleitung/)).toBeInTheDocument();
  });

  it('asks before deleting and before renewing the secret', async () => {
    const { user, count } = await open();
    await user.click(await screen.findByRole('row', { name: /CRM/ }));
    await user.click(await screen.findByRole('button', { name: 'Schlüssel erneuern' }));
    let ask = await screen.findByRole('alertdialog');
    expect(count('POST /webhooks/w-crm/rotate-secret')).toBe(0);
    await user.click(within(ask).getByRole('button', { name: 'Erneuern' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Anzeigen' }));
    expect(await screen.findByText('whsec_second')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Löschen' }));
    ask = await screen.findByRole('alertdialog');
    expect(count('DELETE /webhooks/w-crm')).toBe(0);
    await user.click(within(ask).getByRole('button', { name: 'Löschen' }));
    expect(await screen.findByText('Noch keine Webhooks')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('explains why a role without personal data access sees no webhooks', async () => {
    const { calls } = await open({ me: makeMe('marketing') });
    expect(await screen.findByText(/vollen Zugriff auf Kontaktdaten/)).toBeInTheDocument();
    expect(calls.some((c) => c.path.includes('webhooks'))).toBe(false);
  });

  it('says when a form has reached its limit', async () => {
    await open({ hooks: Array.from({ length: 10 }, (_, i) => ({ ...HOOK, id: `w-${i}` })) });
    expect(await screen.findByRole('button', { name: 'Webhook anlegen' })).toBeDisabled();
    expect(screen.getByText(/höchstens 10 Webhooks/)).toBeInTheDocument();
  });
});

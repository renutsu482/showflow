import { describe, expect, it } from 'vitest';

import { SYSTEM_ROLES } from './permissions.js';
import { canManageWebhooks, updateWebhookBodySchema, webhookBodySchema } from './webhooks.js';

const url = (value: string) => webhookBodySchema.safeParse({ name: 'CRM', url: value }).success;

describe('webhookBodySchema', () => {
  it('accepts an https address and is on by default', () => {
    expect(
      webhookBodySchema.parse({ name: ' CRM ', url: 'https://hooks.example.com/a?key=1' }),
    ).toEqual({ name: 'CRM', url: 'https://hooks.example.com/a?key=1', active: true });
  });

  it('rejects http, credentials in the URL and other ports', () => {
    expect(url('http://hooks.example.com/a')).toBe(false);
    expect(url('https://user:secret@hooks.example.com/a')).toBe(false);
    expect(url('https://hooks.example.com:8443/a')).toBe(false);
    expect(url('https://hooks.example.com:443/a')).toBe(true);
    expect(url('hooks.example.com/a')).toBe(false);
  });

  it.each([
    'https://localhost/a',
    'https://crm.localhost/a',
    'https://intranet/a',
    'https://nas.local/a',
    'https://10.0.0.5/a',
    'https://0x7f.1/a',
    'https://[::1]/a',
  ])('refuses an address that is not public: %s', (value) => expect(url(value)).toBe(false));

  it('does not switch a webhook on when an update leaves it out', () => {
    expect(updateWebhookBodySchema.parse({ name: 'CRM' })).toEqual({ name: 'CRM' });
  });
});

describe('canManageWebhooks', () => {
  it('needs form edit rights and full access to all requests', () => {
    expect(canManageWebhooks(SYSTEM_ROLES.owner)).toBe(true);
    // Sees masked contact data only.
    expect(canManageWebhooks(SYSTEM_ROLES.marketing)).toBe(false);
    // Would receive the requests of other branches.
    expect(canManageWebhooks({ ...SYSTEM_ROLES.owner, locationScoped: true })).toBe(false);
    expect(
      canManageWebhooks({
        ...SYSTEM_ROLES.owner,
        permissions: { ...SYSTEM_ROLES.owner.permissions, leads: 'none' },
      }),
    ).toBe(false);
  });
});

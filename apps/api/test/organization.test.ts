import { permissionsWith } from '@showflow/shared';
import { sql } from 'drizzle-orm';
import { expect, it } from 'vitest';

import { purgeAuditLogs } from '../src/audit/audit.js';
import { auditLogs } from '../src/db/schema.js';
import {
  api,
  createLocation,
  createMember,
  createTenant,
  describeDb,
  login,
  useTestContext,
} from './helpers.js';

describeDb('members, roles, locations and audit log', () => {
  const ctx = useTestContext();

  async function weberSetup() {
    const weber = await createTenant(ctx, 'Küchenstudio Weber', 'weber');
    const hamburg = await createLocation(ctx, weber.tenant.id, 'Hamburg');
    const berlin = await createLocation(ctx, weber.tenant.id, 'Berlin');
    const owner = await createMember(ctx, weber, 'jonas@weber.example', 'owner');
    const manager = await createMember(ctx, weber, 'miriam@weber.example', 'manager');
    const lead = await createMember(ctx, weber, 'lars@weber.example', 'store_lead', [hamburg.id]);
    const marketing = await createMember(ctx, weber, 'tobias@weber.example', 'marketing');
    return { weber, hamburg, berlin, owner, manager, lead, marketing };
  }

  describeDb('permissions', () => {
    it('applies the system role matrix', async () => {
      await weberSetup();
      const owner = await login(ctx, 'jonas@weber.example');
      const manager = await login(ctx, 'miriam@weber.example');
      const lead = await login(ctx, 'lars@weber.example');
      const marketing = await login(ctx, 'tobias@weber.example');

      const status = async (cookie: string, url: string) =>
        (await api(ctx, cookie).get(url)).status;

      expect(await status(owner, '/members')).toBe(200);
      expect(await status(owner, '/roles')).toBe(200);
      expect(await status(owner, '/audit-log')).toBe(200);

      // manager: everything except settings and users
      expect(await status(manager, '/members')).toBe(403);
      expect(await status(manager, '/roles')).toBe(403);
      expect(await status(manager, '/audit-log')).toBe(403);
      expect(await status(manager, '/locations')).toBe(200);

      expect(await status(lead, '/members')).toBe(403);
      expect(await status(marketing, '/members')).toBe(403);

      const me = await api(ctx, marketing).get('/auth/me');
      expect(me.body.role).toMatchObject({ key: 'marketing', piiAccess: false });
      expect(me.body.role.permissions).toEqual(
        permissionsWith('none', {
          overview: 'view',
          reports: 'edit',
          forms: 'edit',
          ad_accounts: 'edit',
        }),
      );
    });

    it('limits store leads to their own locations', async () => {
      const { hamburg, berlin } = await weberSetup();
      const lead = await login(ctx, 'lars@weber.example');

      const list = await api(ctx, lead).get('/locations');
      expect(list.body.locations.map((l: { id: string }) => l.id)).toEqual([hamburg.id]);
      expect((await api(ctx, lead).get(`/locations/${hamburg.id}`)).status).toBe(200);
      expect((await api(ctx, lead).get(`/locations/${berlin.id}`)).status).toBe(404);
      expect(
        (await api(ctx, lead).patch(`/locations/${hamburg.id}`).send({ name: 'X' })).status,
      ).toBe(403);
    });
  });

  describeDb('tenant isolation through the API', () => {
    it('hides and protects another tenant’s records', async () => {
      const { hamburg, lead } = await weberSetup();
      const brandt = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
      await createMember(ctx, brandt, 'katrin@brandt.example', 'owner');
      const katrin = await login(ctx, 'katrin@brandt.example');

      expect((await api(ctx, katrin).get('/locations')).body.locations).toEqual([]);
      expect((await api(ctx, katrin).get(`/locations/${hamburg.id}`)).status).toBe(404);
      expect(
        (await api(ctx, katrin).patch(`/locations/${hamburg.id}`).send({ name: 'Hacked' })).status,
      ).toBe(404);
      expect((await api(ctx, katrin).delete(`/locations/${hamburg.id}`)).status).toBe(404);
      expect((await api(ctx, katrin).delete(`/members/${lead.membership.id}`)).status).toBe(404);
      expect((await api(ctx, katrin).get('/members')).body.members).toHaveLength(1);
    });
  });

  describeDb('locations', () => {
    it('keeps phone, photo and the times customers can wish for', async () => {
      const { hamburg } = await weberSetup();
      const owner = await login(ctx, 'jonas@weber.example');
      const patch = (body: object) => api(ctx, owner).patch(`/locations/${hamburg.id}`).send(body);
      const wishes = await patch({
        phone: '+1 212 555 0100',
        photoUrl: 'https://www.weber.example/muenchen.jpg',
        wishDays: [6, 1],
        wishTimes: ['15:30', '09:00'],
      });
      expect(wishes.body.location).toMatchObject({
        phone: '+1 212 555 0100',
        photoUrl: 'https://www.weber.example/muenchen.jpg',
        wishDays: [1, 6],
        wishTimes: ['09:00', '15:30'],
      });
      expect((await patch({ wishDays: [], wishTimes: [], phone: '', photoUrl: '' })).status).toBe(
        200,
      );
      for (const bad of [
        { photoUrl: 'http://www.weber.example/muenchen.jpg' },
        { wishDays: [8] },
        { wishTimes: ['25:00'] },
        { phone: 'call us' },
      ]) {
        expect((await patch(bad)).status).toBe(400);
      }
    });

    it('creates, updates and deletes locations with contacts and audit entries', async () => {
      const { weber, lead, manager } = await weberSetup();
      const owner = await login(ctx, 'jonas@weber.example');

      const created = await api(ctx, owner).post('/locations').send({
        name: 'München',
        street: 'Ahornstraße 7',
        postalCode: '80469',
        city: 'München',
        leadContactMembershipId: lead.membership.id,
        backupContactMembershipId: manager.membership.id,
        escalationMinutes: 10,
      });
      expect(created.status).toBe(201);
      expect(created.body.location).toMatchObject({
        tenantId: weber.tenant.id,
        timezone: 'Europe/Berlin',
        country: 'DE',
        escalationMinutes: 10,
      });

      expect(created.body.location).toMatchObject({
        phone: '',
        photoUrl: '',
        wishDays: [1, 2, 3, 4, 5, 6],
        wishTimes: ['10:00', '12:00', '14:00', '16:00'],
      });

      const duplicate = await api(ctx, owner).post('/locations').send({ name: 'München' });
      expect(duplicate.status).toBe(409);

      const badTz = await api(ctx, owner)
        .post('/locations')
        .send({ name: 'Köln', timezone: 'Mars/Olympus' });
      expect(badTz.status).toBe(400);

      const id = created.body.location.id as string;
      const updated = await api(ctx, owner)
        .patch(`/locations/${id}`)
        .send({ escalationMinutes: 30 });
      expect(updated.body.location.escalationMinutes).toBe(30);
      expect((await api(ctx, owner).delete(`/locations/${id}`)).status).toBe(204);

      const log = await api(ctx, owner).get('/audit-log');
      const actions = log.body.entries.map((e: { action: string }) => e.action);
      expect(actions.slice(0, 3)).toEqual([
        'location.deleted',
        'location.updated',
        'location.created',
      ]);
      expect(log.body.entries[0].actor.name).toBe('jonas');
    });

    it('rejects the same person as lead and backup contact', async () => {
      const { lead, manager } = await weberSetup();
      const owner = await login(ctx, 'jonas@weber.example');
      const both = {
        leadContactMembershipId: lead.membership.id,
        backupContactMembershipId: lead.membership.id,
      };
      const res = await api(ctx, owner)
        .post('/locations')
        .send({ name: 'Köln', ...both });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('same_contact');

      const created = await api(ctx, owner)
        .post('/locations')
        .send({ name: 'Köln', ...both, backupContactMembershipId: manager.membership.id });
      const path = `/locations/${created.body.location.id}`;
      // Only one of the two is sent; the stored one counts as well.
      const patched = await api(ctx, owner)
        .patch(path)
        .send({ backupContactMembershipId: lead.membership.id });
      expect(patched.body.error.code).toBe('same_contact');
      expect((await api(ctx, owner).get(path)).body.location.backupContactMembershipId).toBe(
        manager.membership.id,
      );
    });

    it('rejects contacts that are not members of the tenant', async () => {
      await weberSetup();
      const brandt = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
      const foreign = await createMember(ctx, brandt, 'katrin@brandt.example', 'owner');
      const owner = await login(ctx, 'jonas@weber.example');
      const res = await api(ctx, owner)
        .post('/locations')
        .send({ name: 'Köln', leadContactMembershipId: foreign.membership.id });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('invalid_contact');
    });
  });

  describeDb('members', () => {
    it('changes role and location scope', async () => {
      const { weber, berlin, lead } = await weberSetup();
      const owner = await login(ctx, 'jonas@weber.example');

      const res = await api(ctx, owner)
        .patch(`/members/${lead.membership.id}`)
        .send({ locationIds: [berlin.id] });
      expect(res.status).toBe(204);

      const leadCookie = await login(ctx, 'lars@weber.example');
      const me = await api(ctx, leadCookie).get('/auth/me');
      expect(me.body.locationIds).toEqual([berlin.id]);

      const promote = await api(ctx, owner)
        .patch(`/members/${lead.membership.id}`)
        .send({ roleId: weber.roles.manager.id });
      expect(promote.status).toBe(204);
      const members = await api(ctx, owner).get('/members');
      const lars = members.body.members.find(
        (m: { email: string }) => m.email === 'lars@weber.example',
      );
      expect(lars).toMatchObject({ roleKey: 'manager', locationIds: [] });
    });

    it('does not let members change their own role or remove themselves', async () => {
      const { weber, owner } = await weberSetup();
      const cookie = await login(ctx, 'jonas@weber.example');
      const self = await api(ctx, cookie)
        .patch(`/members/${owner.membership.id}`)
        .send({ roleId: weber.roles.manager.id });
      expect(self.status).toBe(403);
      expect((await api(ctx, cookie).delete(`/members/${owner.membership.id}`)).status).toBe(403);
    });

    it('lets owners remove other owners', async () => {
      const { weber, owner } = await weberSetup();
      await createMember(ctx, weber, 'anna@weber.example', 'owner');
      const anna = await login(ctx, 'anna@weber.example');
      expect((await api(ctx, anna).delete(`/members/${owner.membership.id}`)).status).toBe(204);
    });

    it('lists member names for contact pickers to settings managers only', async () => {
      const { weber } = await weberSetup();
      const jonas = await login(ctx, 'jonas@weber.example');
      const setupRole = await api(ctx, jonas)
        .post('/roles')
        .send({
          name: 'Einrichtung',
          permissions: permissionsWith('none', { settings: 'edit' }),
          piiAccess: false,
          locationScoped: false,
        });
      await createMember(ctx, weber, 'setup@weber.example', setupRole.body.role.id);
      const setup = await login(ctx, 'setup@weber.example');

      expect((await api(ctx, setup).get('/members')).status).toBe(403);
      const options = await api(ctx, setup).get('/members/options');
      expect(options.status).toBe(200);
      expect(options.body.members).toHaveLength(5);
      // No email or phone number, only whether one is set (for the SMS hint).
      expect(Object.keys(options.body.members[0]).sort()).toEqual(['hasPhone', 'id', 'name']);

      const marketing = await login(ctx, 'tobias@weber.example');
      expect((await api(ctx, marketing).get('/members/options')).status).toBe(403);
    });

    it('does not let non-owners with user management touch owners', async () => {
      const { weber, owner, manager } = await weberSetup();
      const jonas = await login(ctx, 'jonas@weber.example');
      const hrRole = await api(ctx, jonas)
        .post('/roles')
        .send({
          name: 'Personal',
          permissions: permissionsWith('none', { users: 'edit' }),
          piiAccess: false,
          locationScoped: false,
        });
      await createMember(ctx, weber, 'hr@weber.example', hrRole.body.role.id);
      const hr = await login(ctx, 'hr@weber.example');

      expect(
        (
          await api(ctx, hr)
            .patch(`/members/${owner.membership.id}`)
            .send({ roleId: weber.roles.manager.id })
        ).status,
      ).toBe(403);
      expect((await api(ctx, hr).delete(`/members/${owner.membership.id}`)).status).toBe(403);
      expect(
        (
          await api(ctx, hr)
            .patch(`/members/${manager.membership.id}`)
            .send({ roleId: weber.roles.owner.id })
        ).status,
      ).toBe(403);
      // Non-owner changes are fine.
      expect(
        (
          await api(ctx, hr)
            .patch(`/members/${manager.membership.id}`)
            .send({ roleId: weber.roles.marketing.id })
        ).status,
      ).toBe(204);
    });
  });

  describeDb('roles', () => {
    const permissions = permissionsWith('none', { leads: 'view' });

    it('manages custom roles and protects system roles', async () => {
      const { weber } = await weberSetup();
      const owner = await login(ctx, 'jonas@weber.example');

      const created = await api(ctx, owner)
        .post('/roles')
        .send({ name: 'Aushilfe', permissions, piiAccess: false, locationScoped: true });
      expect(created.status).toBe(201);
      const id = created.body.role.id as string;

      expect(
        (
          await api(ctx, owner)
            .post('/roles')
            .send({ name: 'Aushilfe', permissions, piiAccess: false, locationScoped: false })
        ).status,
      ).toBe(409);

      const invalid = await api(ctx, owner)
        .post('/roles')
        .send({
          name: 'Kaputt',
          permissions: { leads: 'edit' },
          piiAccess: false,
          locationScoped: false,
        });
      expect(invalid.status).toBe(400);

      expect(
        (await api(ctx, owner).patch(`/roles/${id}`).send({ piiAccess: true })).body.role.piiAccess,
      ).toBe(true);
      expect(
        (await api(ctx, owner).patch(`/roles/${weber.roles.owner.id}`).send({ piiAccess: false }))
          .status,
      ).toBe(403);
      expect((await api(ctx, owner).delete(`/roles/${weber.roles.manager.id}`)).status).toBe(403);
      expect((await api(ctx, owner).delete(`/roles/${weber.roles.store_lead.id}`)).status).toBe(
        403,
      );

      await createMember(ctx, weber, 'temp@weber.example', id);
      const inUse = await api(ctx, owner).delete(`/roles/${id}`);
      expect(inUse.status).toBe(409);
    });
  });

  describeDb('audit log', () => {
    it('filters by action, person and day, and names removed members', async () => {
      const { lead } = await weberSetup();
      const owner = await login(ctx, 'jonas@weber.example');
      await login(ctx, 'miriam@weber.example');
      expect((await api(ctx, owner).delete(`/members/${lead.membership.id}`)).status).toBe(204);
      const get = async (query: string) => {
        const res = await api(ctx, owner).get(`/audit-log?${query}`);
        return res.body.entries as Array<{
          action: string;
          memberName: string | null;
          actor: { id: string };
        }>;
      };

      const removed = await get('action=member.removed');
      expect(removed).toHaveLength(1);
      expect(removed[0]!.memberName).toBe('lars');
      const own = await get(`actorId=${removed[0]!.actor.id}&action=auth.login,member.removed`);
      expect(own.map((e) => e.action)).toEqual(['member.removed', 'auth.login']);
      expect(await get('to=2020-01-01')).toEqual([]);
      expect(await get('from=2020-01-01')).toHaveLength(3);
      expect((await api(ctx, owner).get('/audit-log?action=nope')).status).toBe(400);
    });

    it('shows only the tenant’s own entries, newest first, with paging', async () => {
      await weberSetup();
      const brandt = await createTenant(ctx, 'Möbelhaus Brandt', 'brandt');
      await createMember(ctx, brandt, 'katrin@brandt.example', 'owner');
      await login(ctx, 'katrin@brandt.example');
      const owner = await login(ctx, 'jonas@weber.example');
      await login(ctx, 'jonas@weber.example');

      const page1 = await api(ctx, owner).get('/audit-log?limit=1');
      expect(page1.body.entries).toHaveLength(1);
      expect(page1.body.nextBefore).toEqual(expect.any(Number));
      const page2 = await api(ctx, owner).get(
        `/audit-log?limit=50&before=${page1.body.nextBefore}`,
      );
      const all = [...page1.body.entries, ...page2.body.entries];
      expect(all.map((e: { action: string }) => e.action)).toEqual(['auth.login', 'auth.login']);
      expect(page2.body.nextBefore).toBeNull();
    });

    it('purges entries older than the retention period', async () => {
      const { weber } = await weberSetup();
      await ctx.owner.db.insert(auditLogs).values([
        {
          tenantId: weber.tenant.id,
          action: 'old',
          createdAt: sql`now() - interval '13 months'` as never,
        },
        {
          tenantId: weber.tenant.id,
          action: 'recent',
          createdAt: sql`now() - interval '11 months'` as never,
        },
        {
          tenantId: null,
          action: 'old.global',
          createdAt: sql`now() - interval '2 years'` as never,
        },
      ]);
      const deleted = await purgeAuditLogs(ctx.owner.db, 12);
      expect(deleted).toBe(2);
      const left = await ctx.owner.db.select({ action: auditLogs.action }).from(auditLogs);
      expect(left.map((l) => l.action)).toEqual(['recent']);
    });
  });
});

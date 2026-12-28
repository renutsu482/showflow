import type { FormField } from '@showflow/shared';
import { describe, expect, it } from 'vitest';

import { sampleLead, webhookPayload } from './payload.js';

const field = (type: FormField['type'], id: string, options: string[] = []): FormField => ({
  id,
  type,
  label: { de: `Frage ${id}`, en: '' },
  help: { de: '', en: '' },
  required: false,
  options: options.map((de) => ({ de, en: '' })),
  width: 'full',
  placeholder: { de: '', en: '' },
});

const delivery = { id: 'd-1', leadId: null, createdAt: new Date('2026-12-23T10:00:00Z') };
const form = { id: 'form-1', name: 'Website' };

describe('webhook payload', () => {
  it('fills a test with a sample answer to every own question', () => {
    const fields = [
      field('name', 'name'),
      field('heading', 'f_heading'),
      field('select', 'f_style', ['Modern', 'Landhaus']),
      field('multiselect', 'f_fronts', ['Matt', 'Holz']),
      field('checkbox', 'f_plan'),
      field('date', 'f_move'),
    ];
    const body = webhookPayload(delivery, form, sampleLead(fields));
    expect(body).toMatchObject({
      id: 'd-1',
      type: 'test',
      createdAt: '2026-12-23T10:00:00.000Z',
      form,
    });
    expect(body.lead.answers).toEqual([
      { fieldId: 'f_style', label: 'Frage f_style', value: 'Modern' },
      { fieldId: 'f_fronts', label: 'Frage f_fronts', value: ['Matt'] },
      { fieldId: 'f_plan', label: 'Frage f_plan', value: true },
      {
        fieldId: 'f_move',
        label: 'Frage f_move',
        value: expect.stringMatching(/^\d{4}-\d\d-\d\d$/),
      },
    ]);
  });

  it('sends only the documented fields of a request', () => {
    const sample = sampleLead([]);
    const stored = {
      ...sample,
      lead: { ...sample.lead, tenantId: 't-1', gclid: 'abc', acknowledgedAt: new Date() },
    };
    const body = webhookPayload({ ...delivery, leadId: 'lead-1' }, form, stored);
    expect(body.type).toBe('lead.created');
    expect(Object.keys(body.lead)).toEqual([
      'id',
      'name',
      'email',
      'phone',
      'location',
      'preferredDate',
      'timeWindow',
      'preferredTime',
      'interest',
      'answers',
      'locale',
      'consents',
      'attribution',
      'duplicateOfLeadId',
    ]);
    expect(Object.keys(body.lead.attribution)).toEqual([
      'channel',
      'channelType',
      'utmSource',
      'utmMedium',
      'utmCampaign',
      'utmContent',
      'utmTerm',
    ]);
  });
});

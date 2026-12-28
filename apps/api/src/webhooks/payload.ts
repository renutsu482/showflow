import {
  isHidden,
  isQuestion,
  type AnswerValue,
  type ConsentKind,
  type FormField,
} from '@showflow/shared';

import type { leads, webhookDeliveries } from '../db/schema.js';

type Lead = Pick<
  typeof leads.$inferSelect,
  | 'id'
  | 'name'
  | 'email'
  | 'phone'
  | 'preferredDate'
  | 'timeWindow'
  | 'preferredTime'
  | 'interest'
  | 'answers'
  | 'locale'
  | 'channel'
  | 'channelType'
  | 'utmSource'
  | 'utmMedium'
  | 'utmCampaign'
  | 'utmContent'
  | 'utmTerm'
  | 'duplicateOfLeadId'
>;

export interface PayloadSource {
  lead: Lead;
  location: { id: string; name: string } | null;
  consents: Record<ConsentKind, boolean>;
}

/** The JSON receivers get. Documented in the README: only add fields, never rename them. */
export function webhookPayload(
  delivery: Pick<typeof webhookDeliveries.$inferSelect, 'id' | 'leadId' | 'createdAt'>,
  form: { id: string; name: string },
  { lead, location, consents }: PayloadSource,
) {
  return {
    id: delivery.id,
    type: delivery.leadId ? ('lead.created' as const) : ('test' as const),
    createdAt: delivery.createdAt.toISOString(),
    form: { id: form.id, name: form.name },
    lead: {
      id: lead.id,
      name: lead.name,
      email: lead.email,
      phone: lead.phone,
      location: location && { id: location.id, name: location.name },
      preferredDate: lead.preferredDate,
      timeWindow: lead.timeWindow,
      preferredTime: lead.preferredTime,
      interest: lead.interest,
      answers: lead.answers.map(({ fieldId, label, value }) => ({ fieldId, label, value })),
      locale: lead.locale,
      consents,
      attribution: {
        channel: lead.channel,
        channelType: lead.channelType,
        utmSource: lead.utmSource,
        utmMedium: lead.utmMedium,
        utmCampaign: lead.utmCampaign,
        utmContent: lead.utmContent,
        utmTerm: lead.utmTerm,
      },
      duplicateOfLeadId: lead.duplicateOfLeadId,
    },
  };
}

function sampleAnswer(field: FormField): AnswerValue {
  switch (field.type) {
    case 'number':
      return 12000;
    case 'date':
      return '2030-01-15';
    case 'checkbox':
      return true;
    case 'select':
      return field.options[0]?.de ?? '';
    case 'multiselect':
      return field.options.slice(0, 1).map((o) => o.de);
    case 'hidden':
      return field.defaultValue || 'Beispielwert';
    default:
      return 'Beispielantwort';
  }
}

/** Fictional request for "send test", with an answer to each of the form's own questions. */
export function sampleLead(fields: FormField[]): PayloadSource {
  return {
    lead: {
      id: '00000000-0000-4000-8000-000000000001',
      name: 'Anna Beispiel',
      email: 'anna.beispiel@example.com',
      // Number range reserved for fiction by the Bundesnetzagentur.
      phone: '+493023125000',
      preferredDate: '2030-01-15',
      timeWindow: 'afternoon',
      preferredTime: null,
      interest: fields.find((f) => f.type === 'interest')?.options[0]?.de ?? null,
      answers: fields
        .filter((f) => isQuestion(f.type) || isHidden(f.type))
        .map((f) => ({ fieldId: f.id, type: f.type, label: f.label.de, value: sampleAnswer(f) })),
      locale: 'de',
      channel: 'google',
      channelType: 'paid',
      utmSource: 'google',
      utmMedium: 'cpc',
      utmCampaign: 'beispiel',
      utmContent: null,
      utmTerm: null,
      duplicateOfLeadId: null,
    },
    location: { id: '00000000-0000-4000-8000-000000000002', name: 'Beispielfiliale' },
    consents: { privacy: true, marketing: false, sms: false },
  };
}

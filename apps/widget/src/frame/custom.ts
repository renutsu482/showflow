import { wishTimes } from '@showflow/shared/branch';
import {
  CODE_SANDBOX,
  CUSTOM_MESSAGE,
  visibleFields,
  type AnswerValue,
  type FormField,
} from '@showflow/shared/constants';

import type { CustomData, ShowflowResult } from '../bridge/types';
import { el } from './dom';
import type { FormDeps } from './form';
import { hiddenValues } from './hidden';
import { localText, type Messages } from './i18n';
import type { FormConfig, LeadRequest } from './types';
import { dateRangeOf, validate } from './validate';

export interface CustomDeps extends Omit<FormDeps, 'reload' | 'typed'> {
  /** Address of the page that runs the code. */
  src: string;
  mode: 'page' | 'popup';
  onClose: () => void;
  /** "failed" can follow "loaded", because the code may break later, but not the reverse. */
  onState: (state: 'loaded' | 'failed') => void;
}

/** What the code calls the fields of the API. */
const NAMES: Record<string, string> = {
  locationId: 'branchId',
  preferredDate: 'day',
  preferredTime: 'time',
};
const nameOf = (path: string) => {
  const field = path.replace(/^(fields|answers|consents|consentTextIds)\./, '');
  return NAMES[field] ?? field;
};

const TEXT_KEYS = ['branchId', 'day', 'time', 'interest', 'name', 'email', 'phone'] as const;

function messageFor(name: string, t: Messages): string {
  switch (name) {
    case 'branchId':
    case 'interest':
      return t.requiredChoice;
    case 'day':
      return t.dayNotOffered;
    case 'time':
      return t.timeNotOffered;
    case 'email':
      return t.invalidEmail;
    case 'phone':
      return t.invalidPhone;
    case 'privacy':
      return t.privacyRequired;
    default:
      return t.required;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasOption = (field: FormField | undefined, value: unknown) =>
  field !== undefined && field.options.some((o) => o.de === value);

/** The rules of the API, so that the sample request in the editor shows what it would refuse. */
function isAnswer(field: FormField, value: unknown): value is AnswerValue {
  switch (field.type) {
    case 'checkbox':
      return typeof value === 'boolean';
    case 'number':
      return typeof value === 'number';
    case 'multiselect':
      return Array.isArray(value) && value.every((v) => hasOption(field, v));
    case 'select':
      return hasOption(field, value);
    case 'date':
      return (
        typeof value === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        !Number.isNaN(Date.parse(value))
      );
    default:
      return typeof value === 'string' && value.length <= (field.type === 'textarea' ? 2000 : 200);
  }
}

/** Days to wish for. Not today: the branch has to confirm the exact time first. */
function daysOf(config: FormConfig, locationId: string) {
  const { min, max } = dateRangeOf(config, locationId);
  const first = new Date(`${min}T00:00:00Z`);
  first.setUTCDate(first.getUTCDate() + 1);
  return { min: first.toISOString().slice(0, 10), max };
}

const wishesOf = (location: FormConfig['locations'][number]) => ({
  wishDays: location.wishDays ?? [],
  wishTimes: location.wishTimes ?? [],
});

function dataFor({ config, t, mode }: CustomDeps): CustomData {
  const { locale, locations, consents } = config;
  const standardLabel = (type: FormField['type']) => {
    const label = (t as unknown as Record<string, unknown>)[
      type === 'locationId' ? 'location' : type
    ];
    return typeof label === 'string' ? label : '';
  };
  return {
    language: locale,
    company: config.company,
    mode,
    branches: locations.map((l) => ({
      id: l.id,
      name: l.name,
      street: l.street ?? '',
      postalCode: l.postalCode ?? '',
      city: l.city,
      country: l.country ?? 'DE',
      phone: l.phone ?? '',
      photoUrl: l.photoUrl ?? '',
      timeZone: l.timezone ?? 'Europe/Berlin',
    })),
    // Hidden fields are between the business and its links.
    fields: config.fields
      .filter((f) => f.type !== 'hidden')
      .map((f) => ({
        id: f.id,
        type: f.type,
        label: localText(f.label, locale, standardLabel(f.type)),
        required: f.required,
        options: f.options.map((o) => ({ value: o.de, label: localText(o, locale, o.de) })),
      })),
    days: Object.fromEntries(locations.map((l) => [l.id, daysOf(config, l.id)])),
    wishes: Object.fromEntries(locations.map((l) => [l.id, wishesOf(l)])),
    consents: {
      privacy: consents.privacy.text,
      marketing: consents.marketing.text,
      sms: consents.sms.text,
    },
    privacyPolicyUrl: config.privacyPolicyUrl,
    privacyLink: t.privacyLink,
  };
}

/**
 * Runs the business's own code in a frame without an origin. The code draws and asks; the
 * request itself is built, checked and sent here.
 */
export function renderCustom(root: HTMLElement, deps: CustomDeps) {
  const { config, t } = deps;
  const { locale } = config;
  let token = config.token;
  let sending = false;
  let loaded = false;
  let openedBefore = false;
  let broken = false;
  let growth = { by: 0, times: 0 };

  const frame = el('iframe', {
    class: 'custom-frame',
    title: config.company,
    sandbox: CODE_SANDBOX,
    src: deps.src,
  });
  root.replaceChildren(frame);

  // The code's page has no origin that could be named here. It gets nothing secret.
  const post = (message: Record<string, unknown>) => frame.contentWindow?.postMessage(message, '*');

  const problem = (message: string, fields: Record<string, string> = {}): ShowflowResult => ({
    ok: false,
    message,
    fields,
  });

  /** Everything in here comes from the code, so nothing about it is certain. */
  function read(input: unknown, consentInput: unknown): LeadRequest | Record<string, string> {
    const request = isRecord(input) ? input : {};
    const consents = isRecord(consentInput) ? consentInput : {};
    const errors: Record<string, string> = {};
    const known: string[] = [...TEXT_KEYS, 'answers'];
    for (const key of Object.keys(request)) if (!known.includes(key)) errors[key] = t.invalidValue;

    const text = (key: (typeof TEXT_KEYS)[number]): string => {
      const value = request[key] ?? '';
      if (typeof value === 'string') return value.trim();
      errors[key] = t.invalidValue;
      return '';
    };
    const [locationId, day, time, interest, name, email, phone] = TEXT_KEYS.map(text) as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];

    const answers: Record<string, AnswerValue> = {};
    if (request.answers !== undefined && !isRecord(request.answers)) {
      errors.answers = t.invalidValue;
    } else {
      for (const [id, value] of Object.entries(request.answers ?? {})) {
        const question = config.fields.find(
          (f) => f.id === id && id.startsWith('f_') && f.type !== 'hidden',
        );
        if (value === null || value === '' || (Array.isArray(value) && value.length === 0))
          continue;
        if (question && isAnswer(question, value)) answers[id] = value;
        else errors[id] = t.invalidValue;
      }
    }
    const fieldOf = (type: FormField['type']) => config.fields.find((f) => f.type === type);
    if (interest && !hasOption(fieldOf('interest'), interest)) errors.interest = t.invalidValue;
    if (!fieldOf('preferredDate')) {
      if (day) errors.day = t.invalidValue;
      if (time) errors.time = t.invalidValue;
    }
    if (Object.keys(errors).length > 0) return errors;

    const agreed = (kind: string) => consents[kind] === true;
    const found = validate(
      {
        locationId: config.locations.some((l) => l.id === locationId) ? locationId : '',
        preferredDate: day,
        timeWindow: '',
        interest,
        name,
        email,
        phone,
        website: '',
        answers,
        privacy: agreed('privacy'),
        marketing: agreed('marketing'),
        sms: agreed('sms'),
      },
      config,
      t,
      visibleFields(config.fields, { ...answers, interest }),
    );
    for (const [key, message] of Object.entries(found)) errors[nameOf(key)] = message;
    const location = config.locations.find((l) => l.id === locationId);
    if (location) {
      const { min, max } = daysOf(config, locationId);
      if (day && (day < min || day > max)) errors.day = t.dayNotOffered;
      else if (time && !(day && wishTimes(wishesOf(location), day).includes(time))) {
        errors.time = t.timeNotOffered;
      }
    }
    if (Object.keys(errors).length > 0) return errors;

    return {
      token,
      website: '',
      parentOrigin: deps.parentOrigin,
      locale,
      locationId,
      preferredDate: day || null,
      preferredTime: time || null,
      timeWindow: null,
      interest: interest || null,
      name,
      email,
      phone,
      answers,
      hidden: hiddenValues(config.fields, deps.params()),
      consents: {
        privacy: agreed('privacy'),
        marketing: agreed('marketing'),
        sms: agreed('sms'),
      },
      // Only of what was shown: for the others nothing is stored, instead of "declined".
      consentTextIds: {
        privacy: config.consents.privacy.id,
        ...('marketing' in consents && { marketing: config.consents.marketing.id }),
        ...('sms' in consents && { sms: config.consents.sms.id }),
      },
      attribution: deps.attribution(),
    };
  }

  async function submit(input: unknown, consents: unknown): Promise<ShowflowResult> {
    const request = read(input, consents);
    if (!('attribution' in request)) return problem(t.fixErrors, request as Record<string, string>);
    const lead = request as LeadRequest;
    let result = await deps.submit(lead);
    if (!result.ok && (result.code === 'form_expired' || result.code === 'invalid_token')) {
      token = await deps.refreshToken(token);
      // This new token counts as just opened: a second try at once would be dropped as a bot's.
      if (result.code === 'invalid_token') return problem(t.expired);
      // Nobody notices: a popup can be open in the background for days.
      result = await deps.submit({ ...lead, token });
    }
    if (result.ok) {
      deps.onSubmitted();
      return { ok: true };
    }
    if (result.code === 'validation_error' && result.fields?.length) {
      const names = result.fields.map((f) => nameOf(f.path));
      return problem(
        t.fixErrors,
        Object.fromEntries(
          names.map((name) => [name, name in lead.answers ? t.invalidValue : messageFor(name, t)]),
        ),
      );
    }
    if (result.status === 429) return problem(t.rateLimited);
    if (result.status === 403) return problem(t.notAllowed);
    return problem(t.failed);
  }

  function resize(height: number): void {
    // Code that is always a bit higher than its frame ("min-height: 100vh" and a margin) would
    // make both grow forever.
    const by = Math.ceil(height) - (parseInt(frame.style.height) || 0);
    growth = { by, times: by > 0 && by === growth.by ? growth.times + 1 : 0 };
    if (growth.times < 5) frame.style.height = `${Math.ceil(height)}px`;
  }

  const onMessage = (event: MessageEvent) => {
    if (event.source !== frame.contentWindow) return;
    const message = event.data as {
      type?: string;
      request?: unknown;
      consents?: unknown;
      height?: unknown;
    } | null;
    switch (message?.type) {
      case CUSTOM_MESSAGE.hello:
        post({ type: CUSTOM_MESSAGE.code, code: config.code, data: dataFor(deps) });
        break;
      case CUSTOM_MESSAGE.submit:
        if (sending) break;
        sending = true;
        submit(message.request, message.consents)
          .catch(() => problem(t.failed))
          .then((result) => {
            sending = false;
            post({ type: CUSTOM_MESSAGE.result, result });
          });
        break;
      case CUSTOM_MESSAGE.size:
        if (deps.mode === 'page' && typeof message.height === 'number' && message.height > 0) {
          resize(message.height);
        }
        break;
      case CUSTOM_MESSAGE.loaded:
        loaded = true;
        if (openedBefore) post({ type: CUSTOM_MESSAGE.opened });
        if (!broken) deps.onState('loaded');
        break;
      case CUSTOM_MESSAGE.failed:
        broken = true;
        deps.onState('failed');
        break;
      case CUSTOM_MESSAGE.close:
        deps.onClose();
        break;
    }
  };
  window.addEventListener('message', onMessage);

  return {
    /** The popup is on screen (again). */
    opened: () => {
      openedBefore = true;
      if (loaded) post({ type: CUSTOM_MESSAGE.opened });
    },
    stop: () => window.removeEventListener('message', onMessage),
  };
}

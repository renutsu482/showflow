import {
  CUSTOM_MESSAGE,
  DEFAULT_DESIGN,
  DEFAULT_THANKS,
  type FormField,
} from '@showflow/shared/constants';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderCustom, type CustomDeps } from './custom';
import { MESSAGES } from './i18n';
import type { FormConfig, LeadRequest, SubmitResult } from './types';

const text = (de = '', en = '') => ({ de, en });
const field = (
  id: string,
  type: FormField['type'],
  overrides: Partial<FormField> = {},
): FormField => ({
  id,
  type,
  label: text(),
  help: text(),
  required: false,
  options: [],
  width: 'full',
  placeholder: text(),
  ...overrides,
});

const t = MESSAGES.de;
const config: FormConfig = {
  token: 'token-1',
  locale: 'de',
  company: 'Küchenstudio Weber',
  code: '<p>code</p>',
  locations: [
    {
      id: 'l-hh',
      name: 'Hamburg',
      city: 'Hamburg',
      street: 'Musterstraße 1',
      postalCode: '20095',
      country: 'DE',
      timezone: 'Europe/Berlin',
      phone: '',
      photoUrl: '',
      wishDays: [1, 2, 3, 4, 5, 6],
      wishTimes: ['10:00', '15:00'],
      dateRange: { min: '2026-12-21', max: '2027-12-21' },
    },
  ],
  fields: [
    field('locationId', 'locationId', { required: true }),
    field('preferredDate', 'preferredDate'),
    field('interest', 'interest', { options: [text('Küche', 'Kitchen')] }),
    field('name', 'name', { required: true }),
    field('email', 'email', { required: true }),
    field('phone', 'phone', { required: true }),
    field('f_note000001', 'textarea', { label: text('Nachricht') }),
    field('f_kind000001', 'select', { options: [text('Vor Ort', 'On site')] }),
    field('f_many000001', 'multiselect', { options: [text('Holz', 'Wood')] }),
    field('f_size000001', 'number'),
    field('f_move000001', 'date'),
    field('f_park000001', 'checkbox'),
    field('f_hid0000001', 'hidden', { label: text('Aktion'), param: 'promo' }),
  ],
  texts: { title: text(), intro: text(), button: text(), thanksTitle: text(), thanksText: text() },
  accentColor: '#1E5A47',
  design: DEFAULT_DESIGN,
  thanks: DEFAULT_THANKS,
  timeWindows: [],
  privacyPolicyUrl: 'https://www.kuechenstudio-weber.example/datenschutz',
  dateRange: { min: '2026-12-21', max: '2027-12-21' },
  consents: {
    privacy: { id: 'c-p', text: 'Datenschutz' },
    marketing: { id: 'c-m', text: 'Angebote' },
    sms: { id: 'c-s', text: 'SMS' },
  },
};

const REQUEST = {
  branchId: 'l-hh',
  day: '2026-12-22',
  time: '15:00',
  interest: 'Küche',
  name: ' Anna Schmidt ',
  email: 'anna@example.com',
  phone: '040 123456',
  answers: { f_note000001: 'Mit Insel' },
};
const CONSENTS = { privacy: true, marketing: false };
const ok = async (): Promise<SubmitResult> => ({ ok: true });

let stop: (() => void) | undefined;

function setup(overrides: Partial<CustomDeps> = {}) {
  const root = document.createElement('main');
  document.body.replaceChildren(root);
  const deps = {
    config,
    t,
    parentOrigin: 'https://www.kuechenstudio-weber.example',
    attribution: () => ({ utmSource: 'google' }),
    params: () => ({ promo: 'winter' }),
    submit: vi.fn<(request: LeadRequest) => Promise<SubmitResult>>(ok),
    refreshToken: vi.fn(async () => 'token-2'),
    onSubmitted: vi.fn(),
    src: 'about:blank',
    mode: 'page' as const,
    onClose: vi.fn(),
    onState: vi.fn(),
    ...overrides,
  };
  stop = renderCustom(root, deps).stop;
  const frame = root.querySelector('iframe')!;
  const inner = frame.contentWindow!;
  const answers = vi.spyOn(inner, 'postMessage').mockImplementation(() => undefined);
  const send = (data: unknown, source: Window = inner) =>
    window.dispatchEvent(new MessageEvent('message', { data, source, origin: 'null' }));
  const submit = async (request: unknown = REQUEST, consents: unknown = CONSENTS) => {
    answers.mockClear();
    send({ type: CUSTOM_MESSAGE.submit, request, consents });
    await vi.waitFor(() => expect(answers).toHaveBeenCalled());
    const last = answers.mock.lastCall![0] as { type: string; result: unknown };
    expect(last.type).toBe(CUSTOM_MESSAGE.result);
    return last.result as { ok: boolean; message?: string; fields?: Record<string, string> };
  };
  return { deps, frame, send, submit, answers };
}

describe('custom form in the form page', () => {
  beforeEach(() => stop?.());
  afterEach(() => vi.restoreAllMocks());

  it('runs the code in a frame without an origin', () => {
    const { frame } = setup();
    expect(frame.getAttribute('sandbox')).toBe(
      'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox',
    );
  });

  it('answers hello with the code and only what the code may know', () => {
    const { send, answers } = setup();
    send({ type: CUSTOM_MESSAGE.hello });
    const message = answers.mock.lastCall![0] as { code: string; data: Record<string, unknown> };
    expect(message.code).toBe('<p>code</p>');
    expect(message.data).toMatchObject({
      language: 'de',
      mode: 'page',
      // Never today: nobody could confirm that in time.
      days: { 'l-hh': { min: '2026-12-22', max: '2027-12-21' } },
      branches: [{ id: 'l-hh', street: 'Musterstraße 1', timeZone: 'Europe/Berlin' }],
    });
    expect(message.data.fields).toContainEqual({
      id: 'interest',
      type: 'interest',
      label: t.interest,
      required: false,
      options: [{ value: 'Küche', label: 'Küche' }],
    });
    expect(JSON.stringify(message)).not.toContain('token-1');
    expect(JSON.stringify(message)).not.toContain('promo');
  });

  it('ignores other windows', () => {
    const { send, answers, deps } = setup();
    send({ type: CUSTOM_MESSAGE.hello }, window);
    send({ type: CUSTOM_MESSAGE.submit, request: REQUEST, consents: CONSENTS }, window);
    expect(answers).not.toHaveBeenCalled();
    expect(deps.submit).not.toHaveBeenCalled();
  });

  it('adds token, attribution and hidden values itself', async () => {
    const { submit, deps } = setup();
    expect(await submit()).toEqual({ ok: true });
    expect(deps.submit).toHaveBeenCalledWith({
      token: 'token-1',
      website: '',
      parentOrigin: 'https://www.kuechenstudio-weber.example',
      locale: 'de',
      locationId: 'l-hh',
      preferredDate: '2026-12-22',
      preferredTime: '15:00',
      timeWindow: null,
      interest: 'Küche',
      name: 'Anna Schmidt',
      email: 'anna@example.com',
      phone: '040 123456',
      answers: { f_note000001: 'Mit Insel' },
      hidden: { f_hid0000001: 'winter' },
      consents: { privacy: true, marketing: false, sms: false },
      // SMS was not shown, so nothing is stored about it.
      consentTextIds: { privacy: 'c-p', marketing: 'c-m' },
      attribution: { utmSource: 'google' },
    });
    expect(deps.onSubmitted).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['an unknown key', { ...REQUEST, token: 'mine' }, 'token'],
    ['a hidden field', { ...REQUEST, answers: { f_hid0000001: 'x' } }, 'f_hid0000001'],
    ['an unknown question', { ...REQUEST, answers: { f_other00001: 'x' } }, 'f_other00001'],
    ['a wrong type', { ...REQUEST, name: { first: 'Anna' } }, 'name'],
    ['a wrong answer', { ...REQUEST, answers: { f_note000001: { a: 1 } } }, 'f_note000001'],
    // The API refuses these too, so the sample request in the editor has to show it.
    ['a label as interest', { ...REQUEST, interest: 'Kitchen' }, 'interest'],
    ['a label as choice', { ...REQUEST, answers: { f_kind000001: 'On site' } }, 'f_kind000001'],
    ['an unknown choice', { ...REQUEST, answers: { f_many000001: ['Wood'] } }, 'f_many000001'],
    ['text as number', { ...REQUEST, answers: { f_size000001: '12' } }, 'f_size000001'],
    ['another date format', { ...REQUEST, answers: { f_move000001: '1/2/27' } }, 'f_move000001'],
    ['text as a tick', { ...REQUEST, answers: { f_park000001: 'yes' } }, 'f_park000001'],
    ['long text', { ...REQUEST, answers: { f_note000001: 'x'.repeat(2001) } }, 'f_note000001'],
  ])('refuses %s', async (_what, request, key) => {
    const { submit, deps } = setup();
    expect(await submit(request)).toEqual({
      ok: false,
      message: t.fixErrors,
      fields: { [key]: t.invalidValue },
    });
    expect(deps.submit).not.toHaveBeenCalled();
  });

  it('accepts values of every kind of question', async () => {
    const answers = {
      f_kind000001: 'Vor Ort',
      f_many000001: ['Holz'],
      f_size000001: 12,
      f_move000001: '2027-01-02',
      f_park000001: true,
    };
    const { submit, deps } = setup();
    expect(await submit({ ...REQUEST, answers })).toEqual({ ok: true });
    expect(deps.submit).toHaveBeenCalledWith(expect.objectContaining({ answers }));
  });

  it('refuses wishes that the form does not ask for', async () => {
    const fields = config.fields.filter((f) => !['preferredDate', 'interest'].includes(f.type));
    const { submit } = setup({ config: { ...config, fields } });
    expect((await submit()).fields).toEqual({
      day: t.invalidValue,
      time: t.invalidValue,
      interest: t.invalidValue,
    });
  });

  it('survives requests that are none', async () => {
    const { submit } = setup();
    expect(await submit(null, 7)).toMatchObject({
      ok: false,
      fields: { branchId: t.requiredChoice, privacy: t.privacyRequired },
    });
  });

  it('checks before sending, with the names the code uses', async () => {
    const { submit, deps } = setup();
    const result = await submit({ ...REQUEST, branchId: '', email: 'anna', time: undefined }, {});
    expect(result.fields).toEqual({
      branchId: t.requiredChoice,
      email: t.invalidEmail,
      privacy: t.privacyRequired,
    });
    expect((await submit({ ...REQUEST, day: '2026-12-21' })).fields).toEqual({
      day: t.dayNotOffered,
    });
    expect((await submit({ ...REQUEST, time: '11:00' })).fields).toEqual({
      time: t.timeNotOffered,
    });
    expect((await submit({ ...REQUEST, day: undefined })).fields).toEqual({
      time: t.timeNotOffered,
    });
    expect(deps.submit).not.toHaveBeenCalled();
  });

  it('names the field when the API refuses it', async () => {
    const refuse = (...paths: string[]) =>
      setup({
        submit: async () => ({
          ok: false,
          status: 400,
          code: 'validation_error',
          fields: paths.map((path) => ({ path })),
        }),
      }).submit();
    expect(await refuse('locationId')).toEqual({
      ok: false,
      message: t.fixErrors,
      fields: { branchId: t.requiredChoice },
    });
    stop!();
    expect((await refuse('preferredTime', 'answers.f_note000001')).fields).toEqual({
      time: t.timeNotOffered,
      f_note000001: t.invalidValue,
    });
  });

  it('sends one request for two quick clicks', async () => {
    let finish = (_: SubmitResult) => {};
    const send1 = vi.fn(() => new Promise<SubmitResult>((resolve) => (finish = resolve)));
    const { send, answers } = setup({ submit: send1 });
    send({ type: CUSTOM_MESSAGE.submit, request: REQUEST, consents: CONSENTS });
    send({ type: CUSTOM_MESSAGE.submit, request: REQUEST, consents: CONSENTS });
    finish({ ok: true });
    await vi.waitFor(() => expect(answers).toHaveBeenCalled());
    expect(send1).toHaveBeenCalledTimes(1);
  });

  it('sends again with a new token after the form was open for too long', async () => {
    const send1 = vi
      .fn<(request: LeadRequest) => Promise<SubmitResult>>(ok)
      .mockResolvedValueOnce({ ok: false, status: 400, code: 'form_expired' });
    const { submit, deps } = setup({ submit: send1 });
    expect(await submit()).toEqual({ ok: true });
    expect(send1.mock.calls.map(([r]) => r.token)).toEqual(['token-1', 'token-2']);
    expect(deps.refreshToken).toHaveBeenCalledWith('token-1');
  });

  it('asks to send again when the token is not valid any more', async () => {
    // The new token is young: the API would take an immediate second try for a bot and drop it.
    const invalid = vi
      .fn<(request: LeadRequest) => Promise<SubmitResult>>(ok)
      .mockResolvedValueOnce({ ok: false, status: 400, code: 'invalid_token' });
    const { submit } = setup({ submit: invalid });
    expect(await submit()).toEqual({ ok: false, message: t.expired, fields: {} });
    expect(invalid).toHaveBeenCalledTimes(1);
    expect(await submit()).toEqual({ ok: true });
    expect(invalid.mock.lastCall![0].token).toBe('token-2');
  });

  it('gives up after one more try, and explains other failures', async () => {
    const expired = vi.fn(async () => ({ ok: false as const, status: 400, code: 'form_expired' }));
    expect(await setup({ submit: expired }).submit()).toMatchObject({ message: t.failed });
    expect(expired).toHaveBeenCalledTimes(2);
    stop!();
    const limited = async () => ({ ok: false as const, status: 429 });
    expect(await setup({ submit: limited }).submit()).toMatchObject({
      message: t.rateLimited,
      fields: {},
    });
    stop!();
    const offline = () => Promise.reject(new Error('offline'));
    expect(await setup({ submit: offline }).submit()).toMatchObject({ message: t.failed });
  });

  it('does not grow forever with code that is always higher than its frame', () => {
    const { send, frame } = setup();
    let height = 700;
    for (let i = 0; i < 50; i++) {
      send({ type: CUSTOM_MESSAGE.size, height });
      height = parseInt(frame.style.height) + 16; // body { min-height: 100vh } and its margin
    }
    expect(parseInt(frame.style.height)).toBeLessThan(900);
    send({ type: CUSTOM_MESSAGE.size, height: 1500 });
    expect(frame.style.height).toBe('1500px');
  });

  it('follows the height of the code in the page, and reports its state', () => {
    const { send, frame, deps } = setup();
    send({ type: CUSTOM_MESSAGE.size, height: 812.4 });
    expect(frame.style.height).toBe('813px');
    send({ type: CUSTOM_MESSAGE.size, height: '1px' });
    expect(frame.style.height).toBe('813px');
    send({ type: CUSTOM_MESSAGE.loaded });
    send({ type: CUSTOM_MESSAGE.failed });
    expect(vi.mocked(deps.onState).mock.calls).toEqual([['loaded'], ['failed']]);
    send({ type: CUSTOM_MESSAGE.close });
    expect(deps.onClose).toHaveBeenCalled();
  });
});

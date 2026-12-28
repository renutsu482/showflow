import { CUSTOM_MESSAGE } from '@showflow/shared/constants';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createBridge, hasDoctype } from './api';
import type { CustomData } from './types';

const branch = (id: string, country: string, timeZone: string) => ({
  id,
  name: id,
  street: 'Musterstraße 1',
  postalCode: '20095',
  city: 'Hamburg',
  country,
  phone: '',
  photoUrl: '',
  timeZone,
});

const data: CustomData = {
  language: 'en',
  company: 'Küchenstudio Weber',
  mode: 'page',
  branches: [branch('hh', 'DE', 'Europe/Berlin'), branch('ny', 'US', 'America/New_York')],
  fields: [],
  days: {
    hh: { min: '2026-12-22', max: '2027-12-21' },
    ny: { min: '2026-12-22', max: '2027-12-21' },
  },
  wishes: {
    hh: { wishDays: [1, 2, 3, 4, 5, 6], wishTimes: ['10:00', '15:00'] },
    ny: { wishDays: [1], wishTimes: ['15:00'] },
  },
  consents: { privacy: 'I agree', marketing: 'News', sms: 'Texts' },
  privacyPolicyUrl: 'https://www.kuechenstudio-weber.example/privacy',
  privacyLink: 'Privacy policy',
};

const REQUEST = { branchId: 'hh', name: 'Anna', email: 'anna@example.com', phone: '040 123456' };

function setup(html: string, visitorZone = 'Europe/Berlin') {
  document.body.innerHTML = html;
  const post = vi.fn();
  const bridge = createBridge(data, post, visitorZone);
  bridge.fillConsents();
  return { ...bridge, post };
}
const boxes = () => [...document.querySelectorAll<HTMLInputElement>('.showflow-consent input')];

describe('bridge', () => {
  beforeEach(() => {
    vi.stubGlobal('navigator', { language: 'de-DE' });
    vi.useFakeTimers({ now: new Date('2026-12-21T09:00:00Z'), toFake: ['Date'] });
  });
  afterEach(() => vi.useRealTimers());

  it('draws all consents unticked, with the privacy policy', () => {
    setup('<div data-showflow-consents></div>');
    expect(boxes().map((b) => b.checked)).toEqual([false, false, false]);
    expect(document.querySelector('.showflow-consent')!.textContent).toBe('I agree Privacy policy');
    expect(document.querySelector<HTMLAnchorElement>('.showflow-consent a')!.href).toBe(
      data.privacyPolicyUrl,
    );
  });

  it('draws only the named consents, and always the privacy one', () => {
    setup('<div data-showflow-consents="privacy marketing"></div>');
    expect(boxes()).toHaveLength(2);
    setup('<div data-showflow-consents="marketing"></div>');
    expect(document.body.textContent).toContain('I agree');
  });

  it('sends the state of the boxes that are in the document', () => {
    const { api, post } = setup('<div data-showflow-consents="privacy marketing"></div>');
    boxes()[0]!.click();
    void api.submit(REQUEST);
    expect(post).toHaveBeenCalledWith({
      type: CUSTOM_MESSAGE.submit,
      request: REQUEST,
      consents: { privacy: true, marketing: false },
    });
  });

  it('sends no consent without a place for the boxes', () => {
    const { api, post } = setup('<p></p>');
    void api.submit(REQUEST);
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ consents: {} }));
  });

  it('keeps the ticks when the code draws the place again', () => {
    const { fillConsents } = setup('<div data-showflow-consents="privacy"></div>');
    boxes()[0]!.click();
    document.body.innerHTML = '<section data-showflow-consents="privacy"></section>';
    fillConsents();
    expect(boxes().map((b) => b.checked)).toEqual([true]);
  });

  it('gives a second submit the result of the running one', async () => {
    const { api, post, receive } = setup('<div data-showflow-consents></div>');
    const first = api.submit(REQUEST);
    const second = api.submit(REQUEST);
    expect(post).toHaveBeenCalledTimes(1);
    receive({ type: CUSTOM_MESSAGE.result, result: { ok: true } });
    expect(await Promise.all([first, second])).toEqual([{ ok: true }, { ok: true }]);
    void api.submit(REQUEST);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('offers times on the days of the branch only', () => {
    const { api } = setup('');
    expect(api.times('hh', '2026-12-22')).toEqual(['10:00', '15:00']);
    expect(api.times('hh', '2026-12-27')).toEqual([]); // Sunday
    expect(api.times('hh', '2026-12-21')).toEqual([]); // today
    expect(api.times('hh', '2028-01-03')).toEqual([]);
    expect(api.times('hh', 'soon')).toEqual([]);
    expect(() => api.times('gone', '2026-12-22')).toThrow(/branch/);
  });

  it('stops offering days that pass while the popup is open', () => {
    const { api } = setup('');
    // Already Tuesday in Hamburg, still Monday in New York.
    vi.setSystemTime(new Date('2026-12-21T23:30:00Z'));
    expect(api.times('hh', '2026-12-22')).toEqual([]);
    expect(api.times('hh', '2026-12-23')).toEqual(['10:00', '15:00']);
    vi.setSystemTime(new Date('2026-12-28T04:00:00Z'));
    expect(api.times('ny', '2026-12-28')).toEqual(['15:00']);
  });

  it('finds the doctype behind comments', () => {
    expect(hasDoctype('\n<!-- a --> <!-- b --><!DOCTYPE html>')).toBe(true);
    expect(hasDoctype('<p>')).toBe(false);
    const start = performance.now();
    expect(hasDoctype('<!-- a -->'.repeat(28) + '<p>')).toBe(false);
    expect(performance.now() - start).toBeLessThan(500);
  });

  it('formats like the country of the branch, in the language of the form', () => {
    const { api } = setup('');
    expect(api.formatDate('hh', '2026-12-28')).toBe('28.12.2026');
    expect(api.formatDate('ny', '2026-12-28')).toBe('12/28/2026');
    const long = { weekday: 'long', day: 'numeric', month: 'long' } as const;
    expect(api.formatDate('ny', '2026-12-28', long)).toBe('Monday, December 28');
    expect(api.formatTime('hh', '15:00')).toBe('15:00');
    expect(api.formatTime('ny', '15:00')).toBe('3:00 PM');
  });

  it("tells the visitor's own time when it is another one", () => {
    const { api } = setup('');
    expect(api.visitorTime('ny', '2026-12-28', '15:00')).toBe('21:00');
    expect(api.visitorTime('hh', '2026-12-28', '15:00')).toBeNull();
    // In between the two changes to summer time the difference is one hour less.
    expect(api.visitorTime('ny', '2027-03-15', '15:00')).toBe('20:00');
    const tokyo = setup('', 'Asia/Tokyo').api;
    expect(tokyo.visitorTime('ny', '2026-12-28', '15:00')).toBe('Di. 05:00');
    vi.stubGlobal('navigator', { language: 'en-US' });
    expect(api.visitorTime('ny', '2026-12-28', '15:00')).toBe('9:00 PM');
  });

  it('calls back every time the popup opens', () => {
    const { api, receive } = setup('');
    const opened = vi.fn();
    api.onOpen(opened);
    receive({ type: CUSTOM_MESSAGE.opened });
    receive({ type: CUSTOM_MESSAGE.opened });
    expect(opened).toHaveBeenCalledTimes(2);
  });
});

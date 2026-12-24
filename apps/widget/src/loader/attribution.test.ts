import { describe, expect, it } from 'vitest';

import {
  firstTouch,
  forgetFirstTouch,
  readAttribution,
  readParams,
  STORAGE_KEY,
} from './attribution';

describe('readAttribution', () => {
  it('reads campaign parameters and drops the query from the landing page', () => {
    const result = readAttribution(
      'https://www.kuechenstudio-weber.example/kuechen?utm_source=google&utm_medium=cpc&utm_campaign=herbst&gclid=abc&email=a%40b.de#top',
      'https://www.google.de/',
    );
    expect(result).toEqual({
      landingPage: 'https://www.kuechenstudio-weber.example/kuechen',
      referrer: 'https://www.google.de/',
      utmSource: 'google',
      utmMedium: 'cpc',
      utmCampaign: 'herbst',
      gclid: 'abc',
    });
  });

  it('keeps an empty referrer as null', () => {
    expect(readAttribution('https://shop.example/', '').referrer).toBeNull();
  });
});

describe('readParams', () => {
  const page = 'https://shop.example/?campaign_id=42&email=a%40b.de&empty=&long=' + 'x'.repeat(500);

  it('returns only the parameters it was asked for', () => {
    expect(readParams(page, ['campaign_id', 'missing', 'empty'])).toEqual({ campaign_id: '42' });
    expect(readParams(page, ['long']).long).toHaveLength(200);
  });

  it('copes with anything it is sent', () => {
    expect(readParams(page, undefined)).toEqual({});
    expect(readParams(page, [7, null, 'a b', {}])).toEqual({});
  });
});

describe('firstTouch', () => {
  const now = 1_800_000_000_000;
  const first = { landingPage: 'https://shop.example/a', utmSource: 'newsletter' };
  const later = { landingPage: 'https://shop.example/b' };

  it('stores the first visit and returns it on later visits', () => {
    localStorage.clear();
    expect(firstTouch(localStorage, first, now)).toEqual(first);
    expect(firstTouch(localStorage, later, now + 86_400_000)).toEqual(first);
  });

  it('starts over after 30 days', () => {
    localStorage.clear();
    firstTouch(localStorage, first, now);
    expect(firstTouch(localStorage, later, now + 31 * 86_400_000)).toEqual(later);
  });

  it('ignores broken entries and can be forgotten', () => {
    localStorage.setItem(STORAGE_KEY, '{broken');
    expect(firstTouch(localStorage, later, now)).toEqual(later);
    forgetFirstTouch(localStorage);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });
});

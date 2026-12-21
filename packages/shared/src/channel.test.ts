import { describe, expect, it } from 'vitest';

import { classifyChannel } from './channel.js';
import type { Attribution } from './constants.js';

const site = 'https://www.kuechenstudio-weber.example/kuechen?x=1';

describe('classifyChannel', () => {
  const cases: Array<[string, Attribution, string, string]> = [
    ['gclid is paid', { landingPage: site, gclid: 'abc' }, 'paid', 'google'],
    ['fbclid is paid', { landingPage: site, fbclid: 'abc' }, 'paid', 'facebook'],
    [
      'paid wins over an organic referrer',
      { landingPage: site, gclid: 'abc', referrer: 'https://www.google.de/' },
      'paid',
      'google',
    ],
    ['utm_medium cpc', { utmMedium: 'CPC', utmSource: 'Google' }, 'paid', 'google'],
    ['utm_medium ppc', { utmMedium: 'ppc', utmSource: 'bing' }, 'paid', 'bing'],
    ['utm_medium paid', { utmMedium: 'paid', utmSource: 'idealo' }, 'paid', 'idealo'],
    [
      'utm_medium paid_social',
      { utmMedium: 'paid_social', utmSource: 'instagram' },
      'paid',
      'instagram',
    ],
    [
      'search referrer',
      { referrer: 'https://www.google.de/', landingPage: site },
      'organic',
      'google',
    ],
    ['other search engine', { referrer: 'https://www.ecosia.org/search?q=k' }, 'organic', 'ecosia'],
    ['social referrer', { referrer: 'https://l.instagram.com/' }, 'organic', 'instagram'],
    ['short link of a network', { referrer: 'https://t.co/xyz' }, 'organic', 'x'],
    ['utm_medium email', { utmMedium: 'email', utmSource: 'newsletter' }, 'organic', 'newsletter'],
    ['utm_medium referral', { utmMedium: 'referral', utmSource: 'partner' }, 'organic', 'partner'],
    ['utm_medium organic', { utmMedium: 'organic' }, 'organic', '(direct)'],
    [
      'unknown site referrer is direct',
      { referrer: 'https://www.moebel-blog.example/post' },
      'direct',
      'moebel-blog.example',
    ],
    ['no data is direct', {}, 'direct', '(direct)'],
    [
      'own site referrer is ignored',
      { referrer: 'https://kuechenstudio-weber.example/', landingPage: site },
      'direct',
      '(direct)',
    ],
    ['unknown medium is direct', { utmMedium: 'print', utmSource: 'flyer' }, 'direct', 'flyer'],
    ['invalid referrer is ignored', { referrer: 'not a url' }, 'direct', '(direct)'],
    ['blank click id is ignored', { gclid: '  ' }, 'direct', '(direct)'],
  ];

  it.each(cases)('%s', (_name, attribution, channelType, channel) => {
    expect(classifyChannel(attribution)).toEqual({ channelType, channel });
  });
});

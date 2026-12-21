import type { Attribution, ChannelType } from './constants.js';

export interface ChannelResult {
  /** Source name, e.g. "google", "facebook", "newsletter" or "(direct)". */
  channel: string;
  channelType: ChannelType;
}

const PAID_MEDIUMS = new Set(['cpc', 'ppc', 'paid', 'paid_social']);
const ORGANIC_MEDIUMS = new Set(['organic', 'social', 'email', 'referral']);

/** Search engines by name; the pattern matches the referrer host. */
const SEARCH_ENGINES: Array<[string, RegExp]> = [
  ['google', /(^|\.)google\.[a-z.]+$/],
  ['bing', /(^|\.)bing\.com$/],
  ['duckduckgo', /(^|\.)duckduckgo\.com$/],
  ['ecosia', /(^|\.)ecosia\.org$/],
  ['yahoo', /(^|\.)yahoo\.[a-z.]+$/],
  ['qwant', /(^|\.)qwant\.com$/],
  ['startpage', /(^|\.)startpage\.com$/],
];

const SOCIAL_NETWORKS: Array<[string, RegExp]> = [
  ['facebook', /(^|\.)(facebook\.com|fb\.com|fb\.me)$/],
  ['instagram', /(^|\.)instagram\.com$/],
  ['linkedin', /(^|\.)(linkedin\.com|lnkd\.in)$/],
  ['xing', /(^|\.)xing\.com$/],
  ['pinterest', /(^|\.)pinterest\.[a-z.]+$/],
  ['tiktok', /(^|\.)tiktok\.com$/],
  ['youtube', /(^|\.)(youtube\.com|youtu\.be)$/],
  ['x', /(^|\.)(x\.com|twitter\.com|t\.co)$/],
];

function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host.replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

const clean = (value: string | null | undefined) => value?.trim().toLowerCase() || null;

const match = (list: Array<[string, RegExp]>, host: string) =>
  list.find(([, pattern]) => pattern.test(host))?.[0] ?? null;

/**
 * Classifies a request by its first-touch attribution:
 * - paid: gclid or fbclid present, or utm_medium is cpc, ppc, paid or paid_social;
 * - organic: no paid signal, and the referrer is a search engine or social
 *   network, or utm_medium is organic, social, email or referral;
 * - direct: everything else.
 * The channel name is utm_source, else the referrer (search engines and social
 * networks by name, other sites by host). A referrer on the landing page's own
 * site is ignored.
 */
export function classifyChannel(attribution: Attribution): ChannelResult {
  const medium = clean(attribution.utmMedium);
  const source = clean(attribution.utmSource);

  const landingHost = hostOf(attribution.landingPage);
  let referrerHost = hostOf(attribution.referrer);
  if (referrerHost && referrerHost === landingHost) referrerHost = null;

  const engine = referrerHost ? match(SEARCH_ENGINES, referrerHost) : null;
  const social = referrerHost ? match(SOCIAL_NETWORKS, referrerHost) : null;
  const referrerName = engine ?? social ?? referrerHost;

  const hasPaidSignal =
    Boolean(attribution.gclid?.trim()) ||
    Boolean(attribution.fbclid?.trim()) ||
    (medium !== null && PAID_MEDIUMS.has(medium));

  let channelType: ChannelType;
  if (hasPaidSignal) channelType = 'paid';
  else if (engine || social || (medium !== null && ORGANIC_MEDIUMS.has(medium)))
    channelType = 'organic';
  else channelType = 'direct';

  const clickIdSource = attribution.gclid?.trim()
    ? 'google'
    : attribution.fbclid?.trim()
      ? 'facebook'
      : null;

  return {
    channel: source ?? referrerName ?? clickIdSource ?? '(direct)',
    channelType,
  };
}

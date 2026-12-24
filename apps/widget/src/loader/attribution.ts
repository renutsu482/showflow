import {
  ATTRIBUTION_PARAMS,
  MAX_FORM_FIELDS,
  MAX_HIDDEN_VALUE,
  PARAM_NAME,
  type Attribution,
} from '@showflow/shared/constants';

export const STORAGE_KEY = 'showflow_first_touch';
export const STORAGE_DAYS = 30;
const DAY_MS = 86_400_000;

/**
 * Attribution of the current page view. The landing page is kept without its
 * query string and fragment (they may contain personal data); campaign
 * parameters are read separately.
 */
export function readAttribution(href: string, referrer: string): Attribution {
  const url = new URL(href);
  const result: Attribution = {
    referrer: referrer || null,
    landingPage: `${url.origin}${url.pathname}`,
  };
  for (const [field, param] of Object.entries(ATTRIBUTION_PARAMS)) {
    const value = url.searchParams.get(param);
    if (value) result[field as keyof typeof ATTRIBUTION_PARAMS] = value;
  }
  return result;
}

/** Values of the URL parameters a form asks for, and of no others. */
export function readParams(href: string, names: unknown): Record<string, string> {
  const { searchParams } = new URL(href);
  return Object.fromEntries(
    (Array.isArray(names) ? names.slice(0, MAX_FORM_FIELDS) : []).flatMap((name: unknown) => {
      const value =
        typeof name === 'string' && PARAM_NAME.test(name) ? searchParams.get(name) : null;
      return value ? [[name, value.slice(0, MAX_HIDDEN_VALUE)]] : [];
    }),
  );
}

interface StoredTouch {
  v: 1;
  savedAt: number;
  data: Attribution;
}

/**
 * First-touch storage in the host page's localStorage. Only used after the
 * website reported consent (ShowflowWidget.grantConsent()), as required by
 * TTDSG §25 for storage that is not strictly necessary.
 */
export function firstTouch(storage: Storage, current: Attribution, now = Date.now()): Attribution {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw) {
      const stored = JSON.parse(raw) as Partial<StoredTouch>;
      if (stored.v === 1 && typeof stored.savedAt === 'number' && stored.data) {
        if (now - stored.savedAt < STORAGE_DAYS * DAY_MS) return stored.data;
      }
    }
    const fresh: StoredTouch = { v: 1, savedAt: now, data: current };
    storage.setItem(STORAGE_KEY, JSON.stringify(fresh));
  } catch {
    // Storage blocked or full: fall back to the current page view.
  }
  return current;
}

export function forgetFirstTouch(storage: Storage): void {
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore blocked storage.
  }
}

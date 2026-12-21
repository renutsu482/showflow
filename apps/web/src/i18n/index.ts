import i18next, { type i18n as I18n } from 'i18next';
import { initReactI18next } from 'react-i18next';

import { PRODUCT_NAME } from '../config/product';
import de from './de.json';
import en from './en.json';

export const LANGUAGES = ['de', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = 'de';

const STORAGE_KEY = 'showflow.language';

export const isLanguage = (value: unknown): value is Language =>
  typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);

/** The language the user picked explicitly on this device, if any. */
export function storedLanguage(): Language | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return isLanguage(value) ? value : null;
  } catch {
    return null;
  }
}

function apply(language: Language) {
  document.documentElement.lang = language;
  return i18n.changeLanguage(language);
}

/** Explicit choice from the user menu; remembered on this device. */
export function chooseLanguage(language: Language) {
  try {
    window.localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // Storage may be unavailable (private mode); the choice then lasts for the session.
  }
  return apply(language);
}

/**
 * Language suggested by data (the user's profile or an invitation). An
 * explicit choice made on this device wins.
 */
export function suggestLanguage(language: string | null | undefined) {
  if (storedLanguage() || !isLanguage(language) || language === i18n.language) return;
  return apply(language);
}

export const i18n: I18n = i18next.createInstance();

void i18n.use(initReactI18next).init({
  resources: { de: { translation: de }, en: { translation: en } },
  lng: storedLanguage() ?? DEFAULT_LANGUAGE,
  fallbackLng: DEFAULT_LANGUAGE,
  supportedLngs: LANGUAGES,
  interpolation: {
    // React escapes output already.
    escapeValue: false,
    defaultVariables: { product: PRODUCT_NAME },
  },
  returnNull: false,
  initAsync: false,
});

document.documentElement.lang = i18n.language;

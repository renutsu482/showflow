import { STANDARD_TEXTS, type LocalText, type TimeWindow } from '@showflow/shared/constants';

const de = {
  ...STANDARD_TEXTS.de,
  chooseLocation: 'Bitte wählen',
  timeWindow: 'Tageszeit',
  timeWindows: {
    morning: 'Vormittag',
    midday: 'Mittag',
    afternoon: 'Nachmittag',
    evening: 'Abend',
  } satisfies Record<TimeWindow, string>,
  chooseInterest: 'Bitte wählen',
  privacyLink: 'Datenschutzerklärung',
  sending: 'Wird gesendet …',
  required: 'Bitte ausfüllen.',
  requiredChoice: 'Bitte auswählen.',
  invalidEmail: 'Bitte eine gültige E-Mail-Adresse eingeben.',
  invalidPhone: 'Bitte eine gültige Telefonnummer eingeben.',
  invalidDate: 'Bitte ein Datum ab heute wählen.',
  invalidValue: 'Bitte einen gültigen Wert eingeben.',
  dayNotOffered: 'Dieser Tag ist nicht verfügbar. Bitte wählen Sie einen anderen.',
  timeNotOffered: 'Diese Uhrzeit ist nicht verfügbar. Bitte wählen Sie eine andere.',
  privacyRequired: 'Bitte stimmen Sie der Verarbeitung Ihrer Angaben zu.',
  loading: 'Formular wird geladen …',
  unavailable: 'Das Formular ist derzeit nicht verfügbar.',
  notAllowed: 'Das Formular darf auf dieser Website nicht angezeigt werden.',
  noLocations: 'Derzeit können keine Anfragen angenommen werden.',
  expired: 'Das Formular war zu lange geöffnet. Bitte senden Sie es noch einmal.',
  rateLimited: 'Zu viele Anfragen. Bitte versuchen Sie es später noch einmal.',
  failed: 'Die Anfrage konnte nicht gesendet werden. Bitte versuchen Sie es noch einmal.',
  fixErrors: 'Bitte prüfen Sie die markierten Felder.',
  formChanged:
    'Das Formular wurde inzwischen geändert. Bitte laden Sie es neu, Ihre Angaben bleiben erhalten.',
  reload: 'Neu laden',
  close: 'Schließen',
  yes: 'Ja',
  no: 'Nein',
};

export type Messages = typeof de;

const en: Messages = {
  ...STANDARD_TEXTS.en,
  chooseLocation: 'Please choose',
  timeWindow: 'Time of day',
  timeWindows: {
    morning: 'Morning',
    midday: 'Midday',
    afternoon: 'Afternoon',
    evening: 'Evening',
  },
  chooseInterest: 'Please choose',
  privacyLink: 'Privacy policy',
  sending: 'Sending …',
  required: 'Please fill in this field.',
  requiredChoice: 'Please choose an option.',
  invalidEmail: 'Please enter a valid email address.',
  invalidPhone: 'Please enter a valid phone number.',
  invalidDate: 'Please choose today or a later date.',
  invalidValue: 'Please enter a valid value.',
  dayNotOffered: 'This day is not available. Please choose another one.',
  timeNotOffered: 'This time is not available. Please choose another one.',
  privacyRequired: 'Please agree to the processing of your details.',
  loading: 'Loading form …',
  unavailable: 'The form is not available at the moment.',
  notAllowed: 'The form may not be shown on this website.',
  noLocations: 'Requests cannot be accepted at the moment.',
  expired: 'The form was open for too long. Please send it again.',
  rateLimited: 'Too many requests. Please try again later.',
  failed: 'Your request could not be sent. Please try again.',
  fixErrors: 'Please check the highlighted fields.',
  formChanged:
    'The form has been changed in the meantime. Please reload it, your entries are kept.',
  reload: 'Reload',
  close: 'Close',
  yes: 'Yes',
  no: 'No',
};

export const MESSAGES = { de, en } as const;

/** A text of the business: in the visitor's language, else German, else the standard text. */
export const localText = (text: LocalText, locale: 'de' | 'en', fallback: string): string =>
  text[locale] || text.de || fallback;

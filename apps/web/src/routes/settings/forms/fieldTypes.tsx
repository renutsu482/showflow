import {
  IconAlignLeft,
  IconBuildingStore,
  IconCalendar,
  IconCalendarEvent,
  IconCheckbox,
  IconCursorText,
  IconEyeOff,
  IconHeading,
  IconHeart,
  IconListCheck,
  IconMail,
  IconNumber123,
  IconPhone,
  IconSelect,
  IconTextCaption,
  IconUser,
  type Icon,
} from '@tabler/icons-react';
import {
  CONTENT_TYPES,
  HIDDEN_TYPES,
  QUESTION_TYPES,
  REMOVABLE_FIELDS,
  STANDARD_TEXTS,
  type FormField,
  type FormFieldType,
  type LocalText,
  type Locale,
} from '@showflow/shared';

export const FIELD_ICONS: Record<FormFieldType, Icon> = {
  locationId: IconBuildingStore,
  name: IconUser,
  email: IconMail,
  phone: IconPhone,
  preferredDate: IconCalendarEvent,
  interest: IconHeart,
  text: IconCursorText,
  textarea: IconAlignLeft,
  number: IconNumber123,
  date: IconCalendar,
  select: IconSelect,
  multiselect: IconListCheck,
  checkbox: IconCheckbox,
  heading: IconHeading,
  paragraph: IconTextCaption,
  hidden: IconEyeOff,
};

export const PALETTE_GROUPS = [
  { id: 'questions', types: QUESTION_TYPES },
  { id: 'content', types: CONTENT_TYPES },
  { id: 'builtIn', types: REMOVABLE_FIELDS },
  { id: 'hidden', types: HIDDEN_TYPES },
] as const;

/** The widget's own label of a built-in field. */
export function standardLabel(type: FormFieldType): LocalText {
  const key = type === 'locationId' ? 'location' : type;
  const read = (locale: Locale) =>
    (STANDARD_TEXTS[locale] as Partial<Record<string, string>>)[key] ?? '';
  return { de: read('de'), en: read('en') };
}

/** As the widget shows it: own text, else the German one, else the standard text. */
export const shownText = (text: LocalText, locale: Locale, standard: LocalText) =>
  text[locale] || text.de || standard[locale];

export const shownLabel = (field: FormField, locale: Locale) =>
  shownText(field.label, locale, standardLabel(field.type));

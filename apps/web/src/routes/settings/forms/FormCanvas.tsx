import { useDraggable, useDroppable } from '@dnd-kit/core';
import {
  hasOptions,
  isAccentColor,
  isHidden,
  isLocked,
  STANDARD_TEXTS,
  type FormField,
  type FormTexts,
  type Locale,
} from '@showflow/shared';
import {
  IconArrowDown,
  IconArrowUp,
  IconArrowsSplit2,
  IconEyeOff,
  IconGripVertical,
  IconLock,
  IconTrash,
} from '@tabler/icons-react';
import { cx, IconButton } from '@showflow/ui';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import type { Draft } from './draft';
import styles from './editor.module.css';
import { shownLabel, shownText } from './fieldTypes';

/** Selection value for the form's own texts. */
export const FORM_SETTINGS = 'form';
/** Drop target behind the last field. */
export const END = 'end';

interface Props {
  draft: Draft;
  company: string;
  locale: Locale;
  selected: string;
  errors: Map<string, string>;
  canEdit: boolean;
  /** Index of the dragged field, -1 for a new one, null when nothing is dragged. */
  dragging: number | null;
  onSelect: (id: string) => void;
  onMove: (id: string, to: number) => void;
  onRemove: (id: string) => void;
}

function Control({ field, locale }: { field: FormField; locale: Locale }) {
  if (field.type === 'multiselect') {
    return (
      <span className={styles.fakeOptions}>
        {field.options.map((option, i) => (
          <span key={i} className={styles.fakeCheck}>
            <span className={styles.fakeBox} />
            {option[locale] || option.de || '…'}
          </span>
        ))}
      </span>
    );
  }
  return (
    <span className={cx(styles.fakeInput, field.type === 'textarea' && styles.fakeTextarea)}>
      {field.placeholder[locale] || field.placeholder.de}
      {hasOptions(field.type) &&
        field.options
          .map((option) => option[locale] || option.de)
          .filter(Boolean)
          .join(' · ')}
    </span>
  );
}

function Preview({ field, locale, name }: { field: FormField; locale: Locale; name: string }) {
  const { t } = useTranslation();
  const label = shownLabel(field, locale);
  const text = label || <span className={styles.placeholder}>{name}</span>;
  if (field.type === 'heading') return <span className={styles.fakeHeading}>{text}</span>;
  if (field.type === 'paragraph') return <span className={styles.fakeParagraph}>{text}</span>;
  if (isHidden(field.type)) {
    return (
      <span className={styles.fakeHidden}>
        <IconEyeOff size={14} aria-hidden />
        <span>
          {text}
          <span className={styles.fakeHelp}>
            {' · '}
            {field.param ? `?${field.param}=…` : t('forms.editor.notShown')}
          </span>
        </span>
      </span>
    );
  }
  const help = field.help[locale] || field.help.de;
  const optional = !field.required && (
    <span className={styles.fakeHelp}> ({STANDARD_TEXTS[locale].optional})</span>
  );
  return (
    <>
      <span className={cx(styles.fakeLabel, field.type === 'checkbox' && styles.fakeCheck)}>
        {field.type === 'checkbox' && <span className={styles.fakeBox} />}
        <span>
          {text}
          {optional}
        </span>
      </span>
      {help && <span className={styles.fakeHelp}>{help}</span>}
      {field.type !== 'checkbox' && <Control field={field} locale={locale} />}
    </>
  );
}

function FieldCard({
  field,
  index,
  count,
  locale,
  selected,
  condition,
  error,
  canEdit,
  dragging,
  onSelect,
  onMove,
  onRemove,
}: {
  field: FormField;
  /** When it is shown, in words. */
  condition: string | null;
  index: number;
  count: number;
  selected: boolean;
  error?: string;
  onSelect: () => void;
  onMove: (to: number) => void;
  onRemove: () => void;
} & Pick<Props, 'locale' | 'canEdit' | 'dragging'>) {
  const { t } = useTranslation();
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: field.id, disabled: !canEdit });
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id: field.id });
  const typeName = t(`forms.types.${field.type}`);
  const name = shownLabel(field, locale) || typeName;
  const notes = [condition && `${field.id}-card-condition`, error && `${field.id}-card-error`];
  const over = isOver && dragging !== null && dragging !== index;
  return (
    <li
      ref={setDropRef}
      className={cx(
        styles.card,
        field.width === 'half' && styles.cardHalf,
        field.width === 'third' && styles.cardThird,
        selected && styles.cardSelected,
        error && styles.cardError,
        isDragging && styles.cardDragging,
        // A field moved down lands behind the one it is dropped on.
        over && (dragging !== -1 && dragging < index ? styles.dropAfter : styles.dropBefore),
      )}
    >
      {canEdit && (
        <span
          ref={setNodeRef}
          className={styles.grip}
          title={t('forms.editor.drag')}
          aria-hidden
          {...listeners}
        >
          <IconGripVertical size={14} />
        </span>
      )}
      <button
        type="button"
        id={`${field.id}-card`}
        className={styles.cardButton}
        aria-label={t('forms.editor.edit', { name })}
        aria-current={selected || undefined}
        aria-describedby={notes.filter(Boolean).join(' ') || undefined}
        onClick={onSelect}
      >
        <Preview field={field} locale={locale} name={typeName} />
      </button>
      {isLocked(field.type) && (
        <span className={styles.lock} title={t('forms.editor.locked')}>
          <IconLock size={14} aria-hidden />
        </span>
      )}
      {condition && (
        <p id={`${field.id}-card-condition`} className={styles.cardCondition}>
          <IconArrowsSplit2 size={14} aria-hidden />
          {condition}
        </p>
      )}
      {error && (
        <p id={`${field.id}-card-error`} className={styles.cardMessage}>
          {t(error)}
        </p>
      )}
      {canEdit && selected && (
        <div className={styles.cardActions}>
          <IconButton
            id={`${field.id}-up`}
            size="sm"
            icon={<IconArrowUp size={14} />}
            label={t('forms.editor.up', { name })}
            disabled={index === 0}
            onClick={() => onMove(index - 1)}
          />
          <IconButton
            id={`${field.id}-down`}
            size="sm"
            icon={<IconArrowDown size={14} />}
            label={t('forms.editor.down', { name })}
            disabled={index === count - 1}
            onClick={() => onMove(index + 1)}
          />
          {!isLocked(field.type) && (
            <IconButton
              size="sm"
              icon={<IconTrash size={14} />}
              label={t('forms.editor.remove', { name })}
              onClick={onRemove}
            />
          )}
        </div>
      )}
    </li>
  );
}

/** The form roughly as visitors see it. Fields are selected, ordered and removed here. */
export function FormCanvas({
  draft,
  company,
  locale,
  selected,
  errors,
  canEdit,
  dragging,
  onSelect,
  onMove,
  onRemove,
}: Props) {
  const { t, i18n } = useTranslation();
  const { fields, texts } = draft;
  const { setNodeRef: setEndRef, isOver: overEnd } = useDroppable({ id: END });
  const [announcement, setAnnouncement] = useState('');
  // Reordering and removing would drop the keyboard focus.
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    if (!focusNext.current) return;
    document.getElementById(focusNext.current)?.focus();
    focusNext.current = null;
  }, [fields]);

  const move = (field: FormField, from: number, to: number) => {
    const last = fields.length - 1;
    const direction = to === 0 ? 'down' : to === last ? 'up' : to < from ? 'up' : 'down';
    focusNext.current = `${field.id}-${direction}`;
    const name = shownLabel(field, locale) || t(`forms.types.${field.type}`);
    setAnnouncement(t('forms.editor.moved', { name, position: to + 1, total: fields.length }));
    onMove(field.id, to);
  };
  const remove = (index: number) => {
    const neighbour = fields[index + 1] ?? fields[index - 1];
    if (neighbour) focusNext.current = `${neighbour.id}-card`;
    onRemove(fields[index]!.id);
  };

  /** Conditional fields are always on the canvas, with a note instead. */
  const conditionOf = ({ showIf }: FormField): string | null => {
    const source = fields.find((f) => f.id === showIf?.fieldId);
    if (!showIf || !source) return null;
    const name = shownLabel(source, locale) || t(`forms.types.${source.type}`);
    if (source.type === 'checkbox') return t('forms.editor.onlyIfChecked', { name });
    const values = source.options
      .filter((o) => showIf.values.includes(o.de))
      .map((o) => o[locale] || o.de);
    return t('forms.editor.onlyIf', {
      name,
      values: new Intl.ListFormat(i18n.language, { type: 'disjunction' }).format(values) || '…',
    });
  };

  const standard = STANDARD_TEXTS;
  const formText = (key: keyof FormTexts, fallback: 'title' | 'intro' | 'submit') =>
    shownText(texts[key], locale, { de: standard.de[fallback], en: standard.en[fallback] });

  return (
    <div className={styles.sheet}>
      <button
        type="button"
        className={cx(styles.sheetHead, selected === FORM_SETTINGS && styles.cardSelected)}
        aria-label={t('forms.editor.formTexts')}
        aria-current={selected === FORM_SETTINGS || undefined}
        onClick={() => onSelect(FORM_SETTINGS)}
      >
        <span className={styles.sheetTitle}>{formText('title', 'title')}</span>
        <span className={styles.fakeParagraph}>
          {formText('intro', 'intro').replaceAll('{company}', company)}
        </span>
      </button>
      <ol className={styles.cards} aria-label={t('forms.editor.preview')}>
        {fields.map((field, index) => (
          <FieldCard
            key={field.id}
            field={field}
            index={index}
            count={fields.length}
            locale={locale}
            selected={selected === field.id}
            condition={conditionOf(field)}
            error={errors.get(field.id)}
            canEdit={canEdit}
            dragging={dragging}
            onSelect={() => onSelect(field.id)}
            onMove={(to) => move(field, index, to)}
            onRemove={() => remove(index)}
          />
        ))}
      </ol>
      <div ref={setEndRef} className={cx(styles.consent, overEnd && styles.dropBefore)}>
        <IconLock size={14} aria-hidden />
        <p>{t('forms.editor.consent')}</p>
      </div>
      <span
        className={styles.sheetSubmit}
        style={isAccentColor(draft.accentColor) ? { background: draft.accentColor } : undefined}
      >
        {formText('button', 'submit')}
      </span>
      <p role="status" className="sf-visually-hidden">
        {announcement}
      </p>
    </div>
  );
}

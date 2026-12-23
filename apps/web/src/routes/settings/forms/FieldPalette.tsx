import { useDraggable } from '@dnd-kit/core';
import type { FormField, FormFieldType } from '@showflow/shared';
import { useTranslation } from 'react-i18next';

import { canAdd } from './draft';
import styles from './editor.module.css';
import { FIELD_ICONS, PALETTE_GROUPS } from './fieldTypes';

interface Props {
  fields: FormField[];
  onAdd: (type: FormFieldType) => void;
}

function PaletteItem({
  type,
  disabled,
  onAdd,
}: {
  type: FormFieldType;
  disabled: boolean;
  onAdd: () => void;
}) {
  const { t } = useTranslation();
  const { setNodeRef, listeners } = useDraggable({ id: `new:${type}`, data: { type }, disabled });
  const Icon = FIELD_ICONS[type];
  return (
    <button
      ref={setNodeRef}
      type="button"
      className={styles.paletteItem}
      disabled={disabled}
      onClick={onAdd}
      {...listeners}
    >
      <Icon size={16} stroke={1.75} aria-hidden />
      {t(`forms.types.${type}`)}
    </button>
  );
}

/** Field types to add with a click or by dragging them into the preview. */
export function FieldPalette({ fields, onAdd }: Props) {
  const { t } = useTranslation();
  return (
    <section className={styles.palette} aria-label={t('forms.editor.palette')}>
      {PALETTE_GROUPS.map((group) => (
        <div key={group.id} className={styles.paletteGroup}>
          <h2 className={styles.columnTitle}>{t(`forms.editor.groups.${group.id}`)}</h2>
          {group.types.map((type) => (
            <PaletteItem
              key={type}
              type={type}
              disabled={!canAdd(fields, type)}
              onAdd={() => onAdd(type)}
            />
          ))}
        </div>
      ))}
    </section>
  );
}

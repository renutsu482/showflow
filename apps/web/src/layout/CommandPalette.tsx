import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { IconSearch } from '@tabler/icons-react';
import { Dialog, Input } from '@showflow/ui';

import { useSession } from '../auth/guards';
import { visibleNavItems } from '../navigation';
import styles from './CommandPalette.module.css';

const normalize = (value: string) =>
  value
    .toLocaleLowerCase('de')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');

/** ⌘K / Ctrl+K: jump to any page the role may open. Record search follows with leads. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onClose={onClose} title={t('search.title')} placement="top">
      {open && <PaletteBody onClose={onClose} />}
    </Dialog>
  );
}

function PaletteBody({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const me = useSession();
  const navigate = useNavigate();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const results = useMemo(() => {
    const q = normalize(query.trim());
    return visibleNavItems(me)
      .map((item) => ({ ...item, text: t(item.label) }))
      .filter((item) => !q || normalize(item.text).includes(q));
  }, [me, query, t]);

  const go = (index: number) => {
    const item = results[index];
    if (!item) return;
    onClose();
    void navigate(item.path);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (results.length === 0) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i + step + results.length) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      go(active);
    }
  };

  const activeId = results[active] ? `${listId}-${results[active].id}` : undefined;

  return (
    <div className={styles.body}>
      <Input
        data-autofocus
        icon={<IconSearch size={14} />}
        role="combobox"
        aria-label={t('search.placeholder')}
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={activeId}
        aria-autocomplete="list"
        placeholder={t('search.placeholder')}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      <ul id={listId} role="listbox" aria-label={t('search.results')} className={styles.list}>
        {results.map((item, index) => {
          const Icon = item.icon;
          return (
            <li
              key={item.id}
              id={`${listId}-${item.id}`}
              role="option"
              aria-selected={index === active}
              className={styles.option}
              onMouseEnter={() => setActive(index)}
              onClick={() => go(index)}
            >
              <Icon size={16} stroke={1.75} aria-hidden />
              {item.text}
            </li>
          );
        })}
      </ul>
      {results.length === 0 && <p className={styles.empty}>{t('search.empty')}</p>}
    </div>
  );
}

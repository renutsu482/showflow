import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { IconCheck } from '@tabler/icons-react';

import styles from './Menu.module.css';
import { cx } from '../../lib/cx';

export interface MenuItem {
  id: string;
  label: ReactNode;
  icon?: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** Set on every item of a single-choice list (e.g. language, workspace). */
  checked?: boolean;
}

export interface MenuTriggerProps {
  ref: Ref<HTMLButtonElement>;
  'aria-haspopup': 'menu';
  'aria-expanded': boolean;
  'aria-controls': string | undefined;
  onClick: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
}

export interface MenuProps {
  /** Renders the button that opens the menu; spread the props onto it. */
  trigger: (props: MenuTriggerProps) => ReactNode;
  items: MenuItem[];
  /** Accessible name of the menu. */
  label: string;
  /** Static content above the items, e.g. the signed-in user. */
  header?: ReactNode;
  align?: 'start' | 'end';
  placement?: 'bottom' | 'top';
  className?: string;
}

/** Menu button following the WAI-ARIA menu pattern. */
export function Menu({
  trigger,
  items,
  label,
  header,
  align = 'start',
  placement = 'bottom',
  className,
}: MenuProps) {
  const [open, setOpen] = useState(false);
  const [initialFocus, setInitialFocus] = useState<'first' | 'last'>('first');
  const rootRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const enabledItems = () =>
    Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? [],
    ).filter((el) => !el.disabled);

  useEffect(() => {
    if (!open) return;
    const list = enabledItems();
    (initialFocus === 'last' ? list.at(-1) : list[0])?.focus();

    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, initialFocus]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };

  const onTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setInitialFocus(event.key === 'ArrowUp' ? 'last' : 'first');
      setOpen(true);
    }
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const list = enabledItems();
    const index = list.indexOf(document.activeElement as HTMLButtonElement);
    const move = (next: number) => {
      event.preventDefault();
      list[(next + list.length) % list.length]?.focus();
    };
    switch (event.key) {
      case 'ArrowDown':
        return move(index + 1);
      case 'ArrowUp':
        return move(index - 1);
      case 'Home':
        return move(0);
      case 'End':
        return move(list.length - 1);
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        return close(true);
      case 'Tab':
        return close(false);
    }
  };

  return (
    <span ref={rootRef} className={cx(styles.root, className)}>
      {trigger({
        ref: triggerRef,
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'aria-controls': open ? menuId : undefined,
        onClick: () => {
          setInitialFocus('first');
          setOpen((v) => !v);
        },
        onKeyDown: onTriggerKeyDown,
      })}
      {open && (
        <div
          className={cx(styles.popover, styles[align], styles[placement])}
          onKeyDown={onMenuKeyDown}
        >
          {header && <div className={styles.header}>{header}</div>}
          <div ref={listRef} id={menuId} role="menu" aria-label={label} className={styles.list}>
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                role={item.checked === undefined ? 'menuitem' : 'menuitemradio'}
                aria-checked={item.checked}
                tabIndex={-1}
                disabled={item.disabled}
                className={cx(styles.item, item.danger && styles.danger)}
                onClick={() => {
                  close(true);
                  item.onSelect();
                }}
              >
                {item.icon && (
                  <span className={styles.icon} aria-hidden>
                    {item.icon}
                  </span>
                )}
                <span className={styles.label}>{item.label}</span>
                {item.checked && <IconCheck size={14} className={styles.check} aria-hidden />}
              </button>
            ))}
          </div>
        </div>
      )}
    </span>
  );
}

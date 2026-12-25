import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { IconCheck } from '@tabler/icons-react';

import styles from './Menu.module.css';
import { cx } from '../../lib/cx';
import { useLeave } from '../../lib/useLeave';

export interface MenuItem {
  id: string;
  label: ReactNode;
  icon?: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** Set on every item of a choice list (e.g. language, workspace, filter values). */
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
  /** Checked items are independent: checkbox semantics, and the menu stays open on a pick. */
  multiple?: boolean;
  className?: string;
}

const GAP = 4;
const EDGE = 8;
/** Matches min-width in Menu.module.css; keeps the popover inside the viewport. */
const MIN_WIDTH = 200;
/** Near the bottom edge a menu runs out of view rather than shrinking to one row. */
const MIN_HEIGHT = 160;

/** Menu button following the WAI-ARIA menu pattern. */
export function Menu({
  trigger,
  items,
  label,
  header,
  align = 'start',
  placement = 'bottom',
  multiple = false,
  className,
}: MenuProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<CSSProperties>();
  const [initialFocus, setInitialFocus] = useState<'first' | 'last'>('first');
  const rootRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  useLeave(open, popoverRef);

  const enabledItems = () =>
    Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]') ?? [],
    ).filter((el) => !el.disabled);

  // Fixed to the trigger's place on screen, so a scrolling toolbar cannot clip the popover.
  useLayoutEffect(() => {
    if (!open) return;
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setPosition({
      ...(placement === 'top'
        ? { bottom: window.innerHeight - rect.top + GAP, maxHeight: rect.top - GAP - EDGE }
        : {
            top: rect.bottom + GAP,
            maxHeight: Math.max(MIN_HEIGHT, window.innerHeight - rect.bottom - GAP - EDGE),
          }),
      ...(align === 'end'
        ? { right: Math.max(EDGE, window.innerWidth - rect.right) }
        : { left: Math.max(EDGE, Math.min(rect.left, window.innerWidth - MIN_WIDTH - EDGE)) }),
    });
  }, [open, align, placement]);

  useEffect(() => {
    if (!open) return;
    const list = enabledItems();
    (initialFocus === 'last' ? list.at(-1) : list[0])?.focus();

    const closeIfOutside = (event: Event) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeIfOutside);
    // The popover does not follow its trigger, so it closes when the page moves.
    window.addEventListener('scroll', closeIfOutside, true);
    window.addEventListener('resize', closeIfOutside);
    return () => {
      document.removeEventListener('pointerdown', closeIfOutside);
      window.removeEventListener('scroll', closeIfOutside, true);
      window.removeEventListener('resize', closeIfOutside);
    };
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
          ref={popoverRef}
          className={styles.popover}
          data-align={align}
          data-placement={placement}
          style={position}
          onKeyDown={onMenuKeyDown}
        >
          {header && <div className={styles.header}>{header}</div>}
          <div ref={listRef} id={menuId} role="menu" aria-label={label} className={styles.list}>
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                role={
                  item.checked === undefined
                    ? 'menuitem'
                    : multiple
                      ? 'menuitemcheckbox'
                      : 'menuitemradio'
                }
                aria-checked={item.checked}
                tabIndex={-1}
                disabled={item.disabled}
                className={cx(styles.item, item.danger && styles.danger)}
                onClick={() => {
                  if (!multiple) close(true);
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

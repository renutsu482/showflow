import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconX } from '@tabler/icons-react';

import styles from './Drawer.module.css';
import { cx } from '../../lib/cx';
import { useLeave } from '../../lib/useLeave';
import { useOverlay } from '../../lib/useOverlay';
import { IconButton } from '../Button/Button';

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** Accessible name of the close button. */
  closeLabel: string;
  children: ReactNode;
  /** Actions pinned to the bottom, e.g. save and delete. */
  footer?: ReactNode;
  /** Shown next to the title, e.g. an icon or a status badge. */
  titleAddon?: ReactNode;
  /**
   * Not modal: rendered in place, so the page can put it beside a list that stays usable.
   * Escape still closes it, wherever the focus is.
   */
  docked?: boolean;
}

/** Right-side record drawer. Full screen on phones. */
export function Drawer({
  open,
  onClose,
  title,
  closeLabel,
  children,
  footer,
  titleAddon,
  docked = false,
}: DrawerProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useOverlay(open && !docked, panelRef, onClose);
  useLeave(open && !docked, rootRef);

  const openerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    if (!open || !docked) return;
    const panel = panelRef.current;
    if (!panel?.contains(document.activeElement)) {
      openerRef.current = document.activeElement as HTMLElement | null;
    }
    panel?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // A dialog on top is what Escape is meant for, even when it lost the focus.
      if (document.querySelector('[aria-modal="true"]:not([data-leaving] *)')) return;
      // In a field of the list, e.g. the search, Escape belongs to that field.
      const target = event.target as Element;
      if (target.matches('input, textarea, select') && !panel?.contains(target)) return;
      onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      // Only when the focus went away with the panel; the user may be in the list already.
      if (document.activeElement === document.body) openerRef.current?.focus?.();
    };
  }, [open, docked]);

  if (!open) return null;

  const content = (
    <>
      <header className={styles.header}>
        {titleAddon}
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        <IconButton icon={<IconX size={16} />} label={closeLabel} onClick={onClose} size="sm" />
      </header>
      <div className={styles.body}>{children}</div>
      {footer && <footer className={styles.footer}>{footer}</footer>}
    </>
  );

  if (docked) {
    return (
      <div
        ref={panelRef}
        className={cx(styles.panel, styles.docked)}
        role="complementary"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        {content}
      </div>
    );
  }

  return createPortal(
    <div ref={rootRef} className={styles.root}>
      {/* No focus change on press: when closing is refused, the field keeps the focus. */}
      <div
        className={styles.overlay}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClose}
        aria-hidden
      />
      <div
        ref={panelRef}
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        {content}
      </div>
    </div>,
    document.body,
  );
}

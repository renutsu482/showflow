import { useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconX } from '@tabler/icons-react';

import styles from './Drawer.module.css';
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
}: DrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useOverlay(open, panelRef, onClose);

  if (!open) return null;
  return createPortal(
    <div className={styles.root}>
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
        <header className={styles.header}>
          {titleAddon}
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          <IconButton icon={<IconX size={16} />} label={closeLabel} onClick={onClose} size="sm" />
        </header>
        <div className={styles.body}>{children}</div>
        {footer && <footer className={styles.footer}>{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

import { useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import styles from './Dialog.module.css';
import { useLeave } from '../../lib/useLeave';
import { useOverlay } from '../../lib/useOverlay';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  /** alertdialog for confirmations that need an explicit answer. */
  role?: 'dialog' | 'alertdialog';
  /** Pinned to the top instead of centred, e.g. the command palette. */
  placement?: 'center' | 'top';
  /** Large for content that needs room, e.g. a preview. */
  size?: 'default' | 'large';
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  role = 'dialog',
  placement = 'center',
  size = 'default',
}: DialogProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  useOverlay(open, panelRef, onClose);
  useLeave(open, rootRef);

  if (!open) return null;
  return createPortal(
    <div ref={rootRef} className={styles.root} data-placement={placement}>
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
        data-size={size}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
      >
        <div className={styles.content}>
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          {description && (
            <p id={descriptionId} className={styles.description}>
              {description}
            </p>
          )}
          {children}
        </div>
        {footer && <footer className={styles.footer}>{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

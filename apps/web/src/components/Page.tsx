import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { IconMenu2 } from '@tabler/icons-react';
import { IconButton, PageHeader, Panel, Toolbar } from '@showflow/ui';

import { useLayout } from '../layout/LayoutContext';
import styles from './Page.module.css';

export interface PageProps {
  title: string;
  icon?: ReactNode;
  actions?: ReactNode;
  /** Filter chips and view options; omit for pages without a view toolbar. */
  toolbar?: ReactNode;
  toolbarEnd?: ReactNode;
  children: ReactNode;
  /**
   * A record beside the panel; null keeps the place ready, so it can slide open.
   * Leave it out on pages (and screens) without one.
   */
  aside?: ReactNode;
}

/** Content panel with a header and an optional toolbar. */
export function Page({ title, icon, actions, toolbar, toolbarEnd, children, aside }: PageProps) {
  const { t } = useTranslation();
  const { openNavigation } = useLayout();
  const panel = (
    <Panel as="div" className={styles.panel}>
      <PageHeader
        title={title}
        icon={icon}
        actions={actions}
        start={
          <IconButton
            className={styles.menuButton}
            icon={<IconMenu2 size={16} />}
            label={t('app.openNavigation')}
            size="sm"
            onClick={openNavigation}
          />
        }
      />
      {(toolbar || toolbarEnd) && (
        <Toolbar label={title} end={toolbarEnd}>
          {toolbar}
        </Toolbar>
      )}
      <div className={styles.body}>{children}</div>
    </Panel>
  );
  if (aside === undefined) return panel;
  return (
    <div className={styles.split}>
      {panel}
      <div className={styles.aside} data-open={Boolean(aside)}>
        <div className={styles.asideInner}>{aside}</div>
      </div>
    </div>
  );
}

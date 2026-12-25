import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { IconX } from '@tabler/icons-react';
import { IconButton, useLeave, useOverlay } from '@showflow/ui';

import { suggestLanguage } from '../i18n';
import { useSession } from '../auth/guards';
import styles from './AppLayout.module.css';
import { AppSidebar } from './AppSidebar';
import { CommandPalette } from './CommandPalette';
import { LayoutContext } from './LayoutContext';

/**
 * App shell. ≥1024px: full sidebar, which the user can collapse. 768–1023px: icon sidebar.
 * <768px: the sidebar opens as a drawer from the menu button in the page header.
 */
export function AppLayout() {
  const { t } = useTranslation();
  const me = useSession();
  const location = useLocation();
  // The mobile navigation remembers the page it was opened on, so it closes
  // by itself once the user navigates.
  const [navOpenOn, setNavOpenOn] = useState<string | null>(null);
  const navOpen = navOpenOn === location.pathname;
  const setNavOpen = useCallback(
    (open: boolean) => setNavOpenOn(open ? location.pathname : null),
    [location.pathname],
  );
  const [searchOpen, setSearchOpen] = useState(false);
  const navRootRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLDivElement>(null);

  useOverlay(navOpen, navRef, () => setNavOpen(false));
  useLeave(navOpen, navRootRef);

  useEffect(() => {
    void suggestLanguage(me.user.locale);
  }, [me.user.locale]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setNavOpenOn(null);
        setSearchOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const actions = useMemo(
    () => ({ openNavigation: () => setNavOpen(true), openSearch: () => setSearchOpen(true) }),
    [setNavOpen],
  );

  return (
    <LayoutContext.Provider value={actions}>
      <div className={styles.shell}>
        <div className={styles.sidebar}>
          <AppSidebar />
        </div>

        {navOpen && (
          <div ref={navRootRef} className={styles.mobileNav}>
            <div className={styles.overlay} onClick={() => setNavOpen(false)} aria-hidden />
            <div
              ref={navRef}
              className={styles.mobilePanel}
              role="dialog"
              aria-modal="true"
              aria-label={t('app.navigation')}
            >
              <IconButton
                className={styles.mobileClose}
                icon={<IconX size={16} />}
                label={t('app.closeNavigation')}
                size="sm"
                onClick={() => setNavOpen(false)}
              />
              <AppSidebar />
            </div>
          </div>
        )}

        <main className={styles.main}>
          <Outlet />
        </main>
      </div>
      <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
    </LayoutContext.Provider>
  );
}

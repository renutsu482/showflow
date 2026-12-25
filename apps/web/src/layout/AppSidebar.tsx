import { NavLink } from 'react-router';
import { useTranslation } from 'react-i18next';
import { IconSearch } from '@tabler/icons-react';
import { Badge, Sidebar, SidebarItemContent, SidebarSection, sidebarItemClass } from '@showflow/ui';

import { useDueFollowUps } from '../api/hooks';
import { useSession } from '../auth/guards';
import { visibleNavItems, type NavItem } from '../navigation';
import { useLayout } from './LayoutContext';
import { UserMenu } from './UserMenu';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';

const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export function AppSidebar() {
  const { t } = useTranslation();
  const me = useSession();
  const { openSearch } = useLayout();
  const items = visibleNavItems(me);
  const due = useDueFollowUps(items.some((i) => i.id === 'followups')).data ?? 0;

  const section = (id: NavItem['section']) => {
    const entries = items.filter((i) => i.section === id);
    if (entries.length === 0) return null;
    return (
      <SidebarSection title={t(`app.sections.${id}`)}>
        {entries.map((item) => {
          const Icon = item.icon;
          const label = t(item.label);
          return (
            <li key={item.id}>
              <NavLink
                to={item.path}
                title={label}
                className={({ isActive }) => sidebarItemClass(isActive)}
              >
                <SidebarItemContent
                  icon={<Icon size={16} stroke={1.75} />}
                  label={label}
                  end={
                    item.id === 'followups' &&
                    due > 0 && (
                      <Badge tone="warning">
                        <span aria-hidden>{due}</span>
                        <span className="sf-visually-hidden">
                          {t('followUps.dueCount', { count: due })}
                        </span>
                      </Badge>
                    )
                  }
                />
              </NavLink>
            </li>
          );
        })}
      </SidebarSection>
    );
  };

  return (
    <Sidebar
      label={t('app.navigation')}
      header={
        <>
          <WorkspaceSwitcher />
          <button
            type="button"
            className={sidebarItemClass(false)}
            onClick={openSearch}
            title={t('search.button')}
            aria-keyshortcuts={isMac() ? 'Meta+K' : 'Control+K'}
          >
            <SidebarItemContent
              icon={<IconSearch size={16} stroke={1.75} />}
              label={t('search.button')}
              end={isMac() ? '⌘K' : 'Strg K'}
            />
          </button>
        </>
      }
      footer={<UserMenu />}
    >
      {section('workspace')}
      {section('setup')}
    </Sidebar>
  );
}

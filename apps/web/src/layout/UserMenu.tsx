import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { IconLogout, IconUserCircle } from '@tabler/icons-react';
import { Avatar, Menu, SidebarItemContent, sidebarItemClass } from '@showflow/ui';

import { useLogout } from '../api/hooks';
import { useSession } from '../auth/guards';
import { chooseLanguage, LANGUAGES } from '../i18n';
import { ProfileDialog } from './ProfileDialog';
import styles from './UserMenu.module.css';

export function UserMenu() {
  const { t, i18n } = useTranslation();
  const me = useSession();
  const navigate = useNavigate();
  const logout = useLogout();
  const [profileOpen, setProfileOpen] = useState(false);

  return (
    <>
      <Menu
        label={t('user.menu')}
        placement="top"
        className={styles.menu}
        header={
          <div className={styles.header}>
            <span className={styles.name}>{me.user.name}</span>
            <span className={styles.email}>{me.user.email}</span>
          </div>
        }
        items={[
          {
            id: 'profile',
            label: t('user.profile'),
            icon: <IconUserCircle size={16} />,
            onSelect: () => setProfileOpen(true),
          },
          ...LANGUAGES.map((language) => ({
            id: `language-${language}`,
            label: t(`languages.${language}`),
            checked: i18n.language === language,
            onSelect: () => void chooseLanguage(language),
          })),
          {
            id: 'logout',
            label: t('user.logout'),
            icon: <IconLogout size={16} />,
            onSelect: () =>
              logout.mutate(undefined, {
                onSettled: () => void navigate('/login', { replace: true }),
              }),
          },
        ]}
        trigger={(props) => (
          <button
            type="button"
            className={sidebarItemClass(false)}
            title={t('user.menu')}
            aria-label={`${t('user.menu')}: ${me.user.name}`}
            {...props}
          >
            <SidebarItemContent
              icon={<Avatar name={me.user.name} size="sm" />}
              label={me.user.name}
            />
          </button>
        )}
      />
      {profileOpen && <ProfileDialog me={me} onClose={() => setProfileOpen(false)} />}
    </>
  );
}

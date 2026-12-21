import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { IconSelector } from '@tabler/icons-react';
import { Avatar, Menu, SidebarItemContent, sidebarItemClass } from '@showflow/ui';

import { useSwitchTenant } from '../api/hooks';
import { useSession } from '../auth/guards';
import { PRODUCT_NAME } from '../config/product';
import styles from './WorkspaceSwitcher.module.css';

export function WorkspaceSwitcher() {
  const { t } = useTranslation();
  const me = useSession();
  const navigate = useNavigate();
  const switchTenant = useSwitchTenant();
  const tenant = me.tenant;
  const name = tenant?.name ?? PRODUCT_NAME;
  const canSwitch = me.tenants.length > 1;

  const content = (
    <SidebarItemContent
      icon={<Avatar name={name} shape="square" size="sm" />}
      label={
        <span className={styles.label}>
          <span className={styles.tenant}>{name}</span>
          <span className={styles.product}>{PRODUCT_NAME}</span>
        </span>
      }
      end={canSwitch ? <IconSelector size={14} /> : undefined}
    />
  );

  if (!canSwitch) {
    return (
      <div className={`${sidebarItemClass(false)} ${styles.static}`} title={name}>
        {content}
      </div>
    );
  }

  return (
    <Menu
      label={t('workspace.list')}
      className={styles.menu}
      items={me.tenants.map((item) => ({
        id: item.id,
        label: item.name,
        icon: <Avatar name={item.name} shape="square" size="sm" />,
        checked: item.id === tenant?.id,
        disabled: switchTenant.isPending,
        onSelect: () => {
          if (item.id === tenant?.id) return;
          switchTenant.mutate(item.id, { onSuccess: () => void navigate('/') });
        },
      }))}
      trigger={(props) => (
        <button
          type="button"
          className={sidebarItemClass(false)}
          title={t('workspace.switch')}
          aria-label={`${t('workspace.switch')}: ${name}`}
          {...props}
        >
          {content}
        </button>
      )}
    />
  );
}

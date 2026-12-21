import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { IconCompass, IconLock } from '@tabler/icons-react';
import { EmptyState } from '@showflow/ui';

import { Page } from '../components/Page';

export function Forbidden() {
  const { t } = useTranslation();
  return (
    <Page title={t('status.forbidden.title')} icon={<IconLock size={16} />}>
      <EmptyState
        icon={<IconLock size={18} />}
        title={t('status.forbidden.title')}
        description={t('status.forbidden.description')}
        action={<Link to="/">{t('status.home')}</Link>}
      />
    </Page>
  );
}

export function NotFound() {
  const { t } = useTranslation();
  return (
    <Page title={t('status.notFound.title')} icon={<IconCompass size={16} />}>
      <EmptyState
        icon={<IconCompass size={18} />}
        title={t('status.notFound.title')}
        description={t('status.notFound.description')}
        action={<Link to="/">{t('status.home')}</Link>}
      />
    </Page>
  );
}

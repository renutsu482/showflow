import { Navigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { IconLock } from '@tabler/icons-react';
import { EmptyState } from '@showflow/ui';

import { useSession } from '../../auth/guards';
import { Page } from '../../components/Page';
import { visibleNavItems } from '../../navigation';

/** Sends the user to the first page their role may open. */
export function Home() {
  const { t } = useTranslation();
  const first = visibleNavItems(useSession())[0];
  if (first) return <Navigate to={first.path} replace />;
  return (
    <Page title={t('status.noAccess.title')}>
      <EmptyState
        icon={<IconLock size={18} />}
        title={t('status.noAccess.title')}
        description={t('status.noAccess.description')}
      />
    </Page>
  );
}

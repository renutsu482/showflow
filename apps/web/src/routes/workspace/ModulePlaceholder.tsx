import { useTranslation } from 'react-i18next';
import { EmptyState } from '@showflow/ui';

import { Page } from '../../components/Page';
import { navItem } from '../../navigation';

/** Empty state for modules that arrive in later phases. */
export function ModulePlaceholder({ id }: { id: string }) {
  const { t } = useTranslation();
  const item = navItem(id);
  const Icon = item.icon;
  return (
    <Page title={t(item.label)} icon={<Icon size={16} stroke={1.75} />}>
      <EmptyState
        icon={<Icon size={18} stroke={1.75} />}
        title={t(`empty.${id}.title`)}
        description={t(`empty.${id}.description`)}
      />
    </Page>
  );
}

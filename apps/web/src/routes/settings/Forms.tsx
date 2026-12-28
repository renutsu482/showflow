import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import {
  IconAbc,
  IconCalendar,
  IconCopy,
  IconForms,
  IconPlus,
  IconToggleRight,
  IconWorld,
} from '@tabler/icons-react';
import { Alert, Badge, Button, EmptyState, IconButton } from '@showflow/ui';

import { useCopyForm, useForms } from '../../api/hooks';
import type { WidgetForm } from '../../api/types';
import { can } from '../../auth/access';
import { useSession } from '../../auth/guards';
import { errorMessage } from '../../components/errors';
import { DataTable, type Column } from '../../components/DataTable';
import { Page } from '../../components/Page';
import { QueryState } from '../../components/QueryState';
import { formatDate } from '../../i18n/format';
import { CreateFormDialog } from './forms/CreateFormDialog';
import settings from './settings.module.css';

export function Forms() {
  const { t } = useTranslation();
  const me = useSession();
  const canEdit = can(me, ['forms', 'edit']);
  const query = useForms();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const open = useCallback(
    (form: WidgetForm) => void navigate(`/settings/forms/${form.id}`),
    [navigate],
  );
  const copy = useCopyForm();
  const { mutate: copyForm, isPending: copying } = copy;

  const columns = useMemo<Column<WidgetForm>[]>(
    () => [
      {
        id: 'name',
        header: t('forms.name'),
        icon: <IconAbc size={14} />,
        cell: (f) =>
          f.custom ? (
            <span className={settings.nameCell}>
              {f.name}
              <Badge>{t('forms.customBadge')}</Badge>
            </span>
          ) : (
            f.name
          ),
      },
      {
        id: 'domains',
        header: t('forms.domains'),
        icon: <IconWorld size={14} />,
        muted: true,
        cell: (f) =>
          f.allowedOrigins.length > 0 ? (
            f.allowedOrigins.map((o) => o.replace(/^https?:\/\//, '')).join(', ')
          ) : (
            // "Active" next to this would read as working; it is shown nowhere.
            <Badge tone="warning">{t('forms.noDomains')}</Badge>
          ),
      },
      {
        id: 'status',
        header: t('forms.status'),
        icon: <IconToggleRight size={14} />,
        cell: (f) =>
          f.active ? (
            <Badge tone="accent">{t('forms.active')}</Badge>
          ) : (
            <Badge>{t('forms.inactive')}</Badge>
          ),
      },
      {
        id: 'created',
        header: t('forms.createdAt'),
        icon: <IconCalendar size={14} />,
        cell: (f) => formatDate(f.createdAt),
      },
      ...(canEdit
        ? [
            {
              id: 'copy',
              header: '',
              align: 'end' as const,
              cell: (f: WidgetForm) => (
                <IconButton
                  size="sm"
                  icon={<IconCopy size={14} />}
                  label={t('forms.copyForm', { name: f.name })}
                  disabled={copying}
                  onClick={(e) => {
                    e.stopPropagation();
                    copyForm(f.id, { onSuccess: ({ form }) => form && open(form) });
                  }}
                />
              ),
            },
          ]
        : []),
    ],
    [t, canEdit, copying, copyForm, open],
  );

  const forms = query.data?.forms ?? [];
  const createButton = canEdit && (
    <Button
      variant="primary"
      size="sm"
      icon={<IconPlus size={14} />}
      onClick={() => setCreating(true)}
    >
      {t('forms.create')}
    </Button>
  );

  return (
    <Page
      title={t('forms.title')}
      icon={<IconForms size={16} stroke={1.75} />}
      actions={createButton}
    >
      {copy.isError && (
        <Alert tone="error">
          {errorMessage(t, copy.error, { name_taken: t('forms.nameTaken') })}
        </Alert>
      )}
      <QueryState query={query}>
        {() =>
          forms.length > 0 ? (
            <DataTable
              label={t('forms.table')}
              data={forms}
              columns={columns}
              getRowId={(f) => f.id}
              minWidth={640}
              onRowActivate={open}
            />
          ) : (
            <EmptyState
              icon={<IconForms size={18} />}
              title={t('forms.emptyTitle')}
              description={t('forms.emptyDescription')}
              action={createButton || undefined}
            />
          )
        }
      </QueryState>

      {creating && <CreateFormDialog onClose={() => setCreating(false)} onCreated={open} />}
    </Page>
  );
}

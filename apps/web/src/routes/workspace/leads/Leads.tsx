import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { IconInbox, IconLayoutKanban, IconPlus, IconTable } from '@tabler/icons-react';
import { Button, cx } from '@showflow/ui';

import { useLeadBoard, useLeads, useLocations } from '../../../api/hooks';
import { can } from '../../../auth/access';
import { useSession } from '../../../auth/guards';
import { Page } from '../../../components/Page';
import { QueryState } from '../../../components/QueryState';
import { useWide } from '../../../lib/useWide';
import {
  activeFilterCount,
  apiSearch,
  parseFilters,
  writeFilters,
  type LeadFilters,
} from './filters';
import { LeadDrawer } from './LeadDrawer';
import { LeadFiltersBar } from './LeadFiltersBar';
import { LeadsBoard } from './LeadsBoard';
import { LeadsTable } from './LeadsTable';
import { NewLeadDialog } from './NewLeadDialog';
import styles from './leads.module.css';

/** Leads workspace: table or board, filters in the URL, record drawer via ?lead=. */
export function Leads() {
  const { t } = useTranslation();
  const me = useSession();
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => parseFilters(params), [params]);
  const selectedId = params.get('lead');
  const editable = can(me, ['leads', 'edit']);
  const isOwner = me.role?.key === 'owner';
  // Who may not see personal data may not enter it either.
  const creatable = editable && Boolean(me.role?.piiAccess);
  const [creating, setCreating] = useState(false);

  const wide = useWide();
  // Changes only while no request is open: moving an open one would drop what is typed in it.
  const [docked, setDocked] = useState(wide);
  if (!selectedId && docked !== wide) setDocked(wide);
  // Unsent notes per request: beside the list, another request is one click away.
  const [noteDrafts] = useState(() => new Map<string, string>());

  const locations = useLocations();
  const table = useLeads(apiSearch(filters, { paged: true }));
  const board = useLeadBoard(apiSearch(filters, { paged: false }), filters.view === 'board');

  const onChange = useCallback(
    (patch: Partial<LeadFilters>) =>
      setParams((current) => writeFilters(current, { ...parseFilters(current), ...patch }), {
        replace: true,
      }),
    [setParams],
  );

  const openLead = useCallback(
    (id: string | null) =>
      setParams((current) => {
        const next = new URLSearchParams(current);
        if (id) next.set('lead', id);
        else next.delete('lead');
        return next;
      }),
    [setParams],
  );

  const viewToggle = (
    <div
      className={styles.viewToggle}
      role="group"
      aria-label={t('leads.view')}
      data-view={filters.view}
    >
      {(
        [
          ['table', IconTable],
          ['board', IconLayoutKanban],
        ] as const
      ).map(([view, Icon]) => (
        <button
          key={view}
          type="button"
          className={cx(styles.viewButton, filters.view === view && styles.viewActive)}
          aria-pressed={filters.view === view}
          onClick={() => onChange({ view, page: 1 })}
        >
          <Icon size={14} aria-hidden />
          {t(`leads.views.${view}`)}
        </button>
      ))}
    </div>
  );

  const drawer = selectedId && (
    <LeadDrawer
      key={selectedId}
      id={selectedId}
      docked={docked}
      noteDrafts={noteDrafts}
      onClose={() => openLead(null)}
      onOpenLead={openLead}
      locations={locations.data ?? []}
      editable={editable}
      isOwner={isOwner}
    />
  );

  return (
    <Page
      aside={docked ? drawer : null}
      title={t('nav.leads')}
      icon={<IconInbox size={16} stroke={1.75} />}
      actions={
        creatable && (
          <Button
            size="sm"
            variant="primary"
            icon={<IconPlus size={14} />}
            onClick={() => setCreating(true)}
          >
            {t('leads.new.title')}
          </Button>
        )
      }
      toolbar={
        <LeadFiltersBar
          filters={filters}
          onChange={onChange}
          locations={locations.data ?? []}
          showStatus={filters.view === 'table'}
        />
      }
      toolbarEnd={viewToggle}
    >
      <div
        className={cx(styles.results, filters.view === 'board' && styles.resultsBoard)}
        // The previous list stays while the next one loads; it must not pass as the new one.
        data-stale={(filters.view === 'table' ? table : board).isPlaceholderData || undefined}
        aria-busy={(filters.view === 'table' ? table : board).isPlaceholderData}
      >
        {filters.view === 'table' ? (
          <QueryState query={table}>
            {() =>
              table.data && (
                <LeadsTable
                  page={table.data}
                  filters={filters}
                  onChange={onChange}
                  selectedId={selectedId}
                  onOpen={(lead) => openLead(lead.id)}
                  filtered={activeFilterCount(filters) > 0}
                />
              )
            }
          </QueryState>
        ) : (
          <QueryState query={board}>
            {() =>
              board.data && (
                <LeadsBoard
                  board={board.data}
                  editable={editable}
                  selectedId={selectedId}
                  onOpen={(lead) => openLead(lead.id)}
                  onShowAll={(status) => onChange({ view: 'table', status: [status], page: 1 })}
                />
              )
            }
          </QueryState>
        )}
      </div>

      {creating && (
        <NewLeadDialog
          locations={locations.data ?? []}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            openLead(id);
          }}
        />
      )}

      {!docked && drawer}
    </Page>
  );
}

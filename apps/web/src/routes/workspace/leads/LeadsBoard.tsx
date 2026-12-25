import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from '@dnd-kit/core';
import type { LeadStatus } from '@showflow/shared';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, cx } from '@showflow/ui';

import { useMoveLead } from '../../../api/hooks';
import type { LeadBoard, LeadListItem } from '../../../api/types';
import { errorMessage } from '../../../components/errors';
import { formatDateTime, formatNumber } from '../../../i18n/format';
import { Glide } from './Glide';
import { AckBadge, ChannelLabel, LeadName, LeadStatusChip } from './LeadBits';
import styles from './leads.module.css';

interface Props {
  board: LeadBoard;
  editable: boolean;
  selectedId: string | null;
  onOpen: (lead: LeadListItem) => void;
  /** Opens the table with only this status, for columns that hold more than the board shows. */
  onShowAll: (status: LeadStatus) => void;
}

interface Offset {
  x: number;
  y: number;
}

function Card({
  lead,
  editable,
  selected,
  heldAt,
  onOpen,
}: {
  lead: LeadListItem;
  editable: boolean;
  selected: boolean;
  heldAt: Offset | null;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: lead.id,
    data: { status: lead.status, name: lead.name },
    disabled: !editable,
  });
  const offset = transform ?? heldAt;
  // Escape cancels the drag and must not close the request beside the board as well.
  useEffect(() => {
    if (!isDragging) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isDragging]);
  return (
    <div
      ref={setNodeRef}
      data-lead={lead.id}
      className={cx(styles.card, selected && styles.cardSelected, offset && styles.dragging)}
      style={offset ? { transform: `translate(${offset.x}px, ${offset.y}px)` } : undefined}
      {...attributes}
      {...listeners}
      // Enter opens the record; space picks the card up (dnd-kit keyboard sensor).
      onKeyDown={(event) => {
        if (event.key === 'Enter') onOpen();
        else listeners?.onKeyDown?.(event);
      }}
      onClick={onOpen}
    >
      <div className={styles.cardTop}>
        <LeadName lead={lead} />
        <AckBadge lead={lead} />
      </div>
      <div className={styles.cardMeta}>
        <span>{lead.locationName ?? t('common.notSet')}</span>
        <ChannelLabel channel={lead.channel} type={lead.channelType} />
      </div>
      <div className={styles.cardTime}>{formatDateTime(lead.createdAt)}</div>
    </div>
  );
}

function Column({
  column,
  children,
  onShowAll,
}: {
  column: LeadBoard['columns'][number];
  children: React.ReactNode;
  onShowAll: () => void;
}) {
  const { t } = useTranslation();
  const { setNodeRef, isOver } = useDroppable({ id: column.status });
  return (
    <section
      ref={setNodeRef}
      className={cx(styles.column, isOver && styles.columnOver)}
      aria-label={t(`leadStatus.${column.status}`)}
    >
      <header className={styles.columnHeader}>
        <LeadStatusChip status={column.status} />
        <span className={styles.count}>{formatNumber(column.total)}</span>
      </header>
      <div className={styles.cards}>{children}</div>
      {column.total > column.leads.length && (
        <p className={styles.more}>
          {t('leads.board.more', { count: column.total - column.leads.length })}{' '}
          <button type="button" className={styles.link} onClick={onShowAll}>
            {t('leads.board.showAll')}
          </button>
        </p>
      )}
    </section>
  );
}

/** Kanban by status. Dragging a card sets the status; also works with the keyboard. */
export function LeadsBoard({ board, editable, selectedId, onOpen, onShowAll }: Props) {
  const { t } = useTranslation();
  const move = useMoveLead();
  // A dropped card stays where it was let go until the board with its new place is there.
  const [landing, setLanding] = useState<{ id: string; at: Offset; board: LeadBoard } | null>(null);
  const sensors = useSensors(
    // A small distance keeps a click a click.
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor),
  );

  const label = (status: unknown) => t(`leadStatus.${String(status)}`);
  const nameOf = (data: unknown) =>
    (data as { name?: string } | undefined)?.name || t('common.notSet');
  const announcements = useMemo<Announcements>(
    () => ({
      onDragStart: ({ active }) => t('leads.board.picked', { name: nameOf(active.data.current) }),
      onDragOver: ({ active, over }) =>
        over
          ? t('leads.board.over', { name: nameOf(active.data.current), status: label(over.id) })
          : undefined,
      onDragEnd: ({ active, over }) =>
        over
          ? t('leads.board.dropped', { name: nameOf(active.data.current), status: label(over.id) })
          : t('leads.board.cancelled'),
      onDragCancel: () => t('leads.board.cancelled'),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t],
  );

  const onDragEnd = ({ active, over, delta }: DragEndEvent) => {
    const from = (active.data.current as { status?: LeadStatus } | undefined)?.status;
    const to = over?.id as LeadStatus | undefined;
    if (!to || to === from) return;
    const id = String(active.id);
    setLanding({ id, at: delta, board });
    move.mutate({ id, status: to }, { onSettled: () => setLanding(null) });
  };

  return (
    <>
      {move.isError && (
        <div className={styles.notice}>
          <Alert tone="error">{errorMessage(t, move.error)}</Alert>
        </div>
      )}
      <DndContext
        sensors={sensors}
        onDragEnd={onDragEnd}
        accessibility={{
          announcements,
          screenReaderInstructions: { draggable: t('leads.board.instructions') },
        }}
      >
        <Glide board={board} className={styles.board}>
          {board.columns.map((column) => (
            <Column key={column.status} column={column} onShowAll={() => onShowAll(column.status)}>
              {column.leads.map((lead) => (
                <Card
                  key={lead.id}
                  lead={lead}
                  editable={editable}
                  selected={selectedId === lead.id}
                  heldAt={landing?.id === lead.id && landing.board === board ? landing.at : null}
                  onOpen={() => onOpen(lead)}
                />
              ))}
            </Column>
          ))}
        </Glide>
      </DndContext>
    </>
  );
}

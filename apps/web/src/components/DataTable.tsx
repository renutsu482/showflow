import { useMemo, type ReactNode } from 'react';
import { createColumnHelper, tableFeatures, useTable, type RowData } from '@tanstack/react-table';
import { IconArrowDown, IconArrowUp } from '@tabler/icons-react';
import { TBody, THead, Table, Td, Th, Tr } from '@showflow/ui';

import styles from './DataTable.module.css';

export interface Column<T> {
  id: string;
  header: string;
  /** Field-type icon in the header cell. */
  icon?: ReactNode;
  cell: (row: T) => ReactNode;
  align?: 'start' | 'end';
  muted?: boolean;
  /** Sorted on the server; the header becomes a button. */
  sortable?: boolean;
}

export interface SortState {
  id: string;
  dir: 'asc' | 'desc';
}

export interface DataTableProps<T extends RowData> {
  label: string;
  data: T[];
  columns: Column<T>[];
  getRowId: (row: T) => string;
  /** Opens the record, usually in the drawer. */
  onRowActivate?: (row: T) => void;
  selectedId?: string | null;
  minWidth?: number;
  sort?: SortState;
  /** Clicking the sorted column flips the direction; another column starts descending. */
  onSortChange?: (sort: SortState) => void;
  /** Accessible label for sort buttons, e.g. "Sortieren nach Name". */
  sortLabel?: (header: string) => string;
}

const features = tableFeatures({});

/**
 * TanStack Table drives the row model; markup and styling come from the UI
 * package. Sorting and filtering features join here with the leads view.
 */
export function DataTable<T extends RowData>({
  label,
  data,
  columns,
  getRowId,
  onRowActivate,
  selectedId,
  minWidth,
  sort,
  onSortChange,
  sortLabel = (header) => header,
}: DataTableProps<T>) {
  const tableColumns = useMemo(() => {
    const helper = createColumnHelper<typeof features, T>();
    return helper.columns(
      columns.map((column) =>
        helper.display({ id: column.id, cell: (ctx) => column.cell(ctx.row.original) }),
      ),
    );
  }, [columns]);

  const table = useTable({
    features,
    columns: tableColumns,
    data,
    getRowId: (row) => getRowId(row),
  });

  const byId = new Map(columns.map((c) => [c.id, c]));

  return (
    <Table label={label} minWidth={minWidth}>
      <THead>
        <Tr>
          {columns.map((column) => {
            const sorted = sort?.id === column.id ? sort.dir : null;
            return (
              <Th
                key={column.id}
                icon={column.icon}
                align={column.align}
                aria-sort={
                  sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined
                }
              >
                {column.sortable && onSortChange ? (
                  <button
                    type="button"
                    className={styles.sort}
                    aria-label={sortLabel(column.header)}
                    onClick={() =>
                      onSortChange({
                        id: column.id,
                        dir: sorted === 'desc' ? 'asc' : 'desc',
                      })
                    }
                  >
                    {column.header}
                    {sorted === 'asc' && <IconArrowUp size={12} aria-hidden />}
                    {sorted === 'desc' && <IconArrowDown size={12} aria-hidden />}
                  </button>
                ) : (
                  column.header
                )}
              </Th>
            );
          })}
        </Tr>
      </THead>
      <TBody>
        {table.getRowModel().rows.map((row) => (
          <Tr
            key={row.id}
            onActivate={onRowActivate ? () => onRowActivate(row.original) : undefined}
            selected={selectedId === undefined ? undefined : selectedId === row.id}
          >
            {row.getAllCells().map((cell) => {
              const column = byId.get(cell.column.id);
              return (
                <Td key={cell.id} align={column?.align} muted={column?.muted}>
                  <table.FlexRender cell={cell} />
                </Td>
              );
            })}
          </Tr>
        ))}
      </TBody>
    </Table>
  );
}

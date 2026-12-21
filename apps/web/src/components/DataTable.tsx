import { useMemo, type ReactNode } from 'react';
import { createColumnHelper, tableFeatures, useTable, type RowData } from '@tanstack/react-table';
import { TBody, THead, Table, Td, Th, Tr } from '@showflow/ui';

export interface Column<T> {
  id: string;
  header: string;
  /** Field-type icon in the header cell. */
  icon?: ReactNode;
  cell: (row: T) => ReactNode;
  align?: 'start' | 'end';
  muted?: boolean;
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
          {columns.map((column) => (
            <Th key={column.id} icon={column.icon} align={column.align}>
              {column.header}
            </Th>
          ))}
        </Tr>
      </THead>
      <TBody>
        {table.getRowModel().rows.map((row) => (
          <Tr
            key={row.id}
            onActivate={onRowActivate ? () => onRowActivate(row.original) : undefined}
            selected={selectedId === row.id}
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

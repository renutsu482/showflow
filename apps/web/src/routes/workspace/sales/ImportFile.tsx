import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MAX_IMPORT_ROWS, type SaleRow } from '@showflow/shared';
import { Alert, Badge, Button, Field, Select } from '@showflow/ui';

import { useImportSales } from '../../../api/hooks';
import type { SaleImportResult } from '../../../api/types';
import { useSession } from '../../../auth/guards';
import { DataTable, type Column } from '../../../components/DataTable';
import { errorMessage } from '../../../components/errors';
import { formatCurrency, formatDate, formatNumber } from '../../../i18n/format';
import styles from './sales.module.css';
import {
  COLUMN_FIELDS,
  guessColumns,
  readRows,
  REQUIRED_FIELDS,
  type ColumnField,
  type Columns,
} from './salesFile';

const PREVIEW_ROWS = 5;
const PROBLEMS_SHOWN = 20;

const storageKey = (tenantId: string | undefined) => `showflow.sales-columns.${tenantId}`;

/** Only headings are remembered, never content of the file. */
function lastColumns(key: string): Partial<Columns> | null {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(key) ?? 'null');
    return value && typeof value === 'object' ? (value as Partial<Columns>) : null;
  } catch {
    return null;
  }
}

function remember(key: string, columns: Columns) {
  try {
    window.localStorage.setItem(key, JSON.stringify(columns));
  } catch {
    // Without storage the columns are guessed again next time.
  }
}

/** Columns, preview and problems of a chosen file. */
export function ImportFile({
  fileName,
  table,
  onCancel,
  onDone,
}: {
  fileName: string;
  table: string[][];
  onCancel: () => void;
  onDone: (result: SaleImportResult) => void;
}) {
  const { t } = useTranslation();
  const key = storageKey(useSession().tenant?.id);
  const headings = useMemo(() => [...new Set(table[0]!.filter(Boolean))], [table]);
  const [columns, setColumns] = useState(() => guessColumns(headings, lastColumns(key)));
  const send = useImportSales();

  const complete = REQUIRED_FIELDS.every((field) => columns[field]);
  const { rows, problems, repeated } = useMemo(
    () => (complete ? readRows(table, columns) : { rows: [], problems: [], repeated: 0 }),
    [table, columns, complete],
  );
  const tooMany = rows.length > MAX_IMPORT_ROWS;

  const field = (name: ColumnField) => {
    const required = REQUIRED_FIELDS.includes(name);
    return (
      <Field
        key={name}
        label={t(`sales.columns.${name}`)}
        required={required}
        hint={name === 'amount' || name === 'status' ? t(`sales.columns.${name}Hint`) : undefined}
      >
        <Select
          value={columns[name] ?? ''}
          placeholder={t(required ? 'sales.columns.choose' : 'sales.columns.none')}
          options={headings.map((heading) => ({ value: heading, label: heading }))}
          onChange={(e) => setColumns({ ...columns, [name]: e.target.value || null })}
        />
      </Field>
    );
  };

  const preview: Column<SaleRow>[] = [
    {
      id: 'orderNo',
      header: t('sales.columns.orderNo'),
      cell: (row) => (
        <>
          {row.orderNo} {row.cancelled && <Badge tone="danger">{t('sales.cancelled')}</Badge>}
        </>
      ),
    },
    {
      id: 'soldOn',
      header: t('sales.columns.soldOn'),
      cell: (row) => formatDate(`${row.soldOn}T12:00:00Z`),
    },
    {
      id: 'amount',
      header: t('sales.columns.amount'),
      align: 'end',
      cell: (row) => formatCurrency(row.amountCents / 100),
    },
    { id: 'email', header: t('sales.columns.email'), cell: (row) => row.email ?? '–' },
    { id: 'phone', header: t('sales.columns.phone'), cell: (row) => row.phone ?? '–' },
  ];

  return (
    <>
      <p>
        <strong>{fileName}</strong>{' '}
        <span className={styles.muted}>{t('sales.file.lines', { count: table.length - 1 })}</span>
      </p>
      <div className={styles.columns}>{COLUMN_FIELDS.map(field)}</div>
      {!complete && <Alert tone="info">{t('sales.columns.missing')}</Alert>}
      {complete && !columns.email && !columns.phone && (
        <Alert tone="warning">{t('sales.columns.noContact')}</Alert>
      )}
      {repeated > 0 && (
        <Alert tone="warning">{t('sales.file.repeated', { count: repeated })}</Alert>
      )}
      {tooMany && (
        <Alert tone="error">
          {t('sales.file.tooMany', { max: formatNumber(MAX_IMPORT_ROWS) })}
        </Alert>
      )}
      {problems.length > 0 && (
        <Alert tone="warning" title={t('sales.problems.title', { count: problems.length })}>
          <ul className={styles.problems}>
            {problems.slice(0, PROBLEMS_SHOWN).map((p) => (
              <li key={p.line}>
                {t('sales.problems.line', { line: p.line })}
                {p.orderNo && ` (${p.orderNo})`}: {t(`sales.problems.${p.reason}`)}
              </li>
            ))}
          </ul>
          {problems.length > PROBLEMS_SHOWN &&
            t('sales.problems.more', { count: problems.length - PROBLEMS_SHOWN })}
        </Alert>
      )}
      {rows.some((row) => row.cancelled) && (
        <p className={styles.muted}>
          {t('sales.file.cancelled', { count: rows.filter((row) => row.cancelled).length })}
        </p>
      )}
      {rows.length > 0 && (
        <DataTable
          label={t('sales.file.preview')}
          data={rows.slice(0, PREVIEW_ROWS)}
          columns={preview}
          getRowId={(row) => String(rows.indexOf(row))}
          minWidth={640}
        />
      )}
      {send.isError && <Alert tone="error">{errorMessage(t, send.error)}</Alert>}
      <div className={styles.actions}>
        <Button
          variant="primary"
          disabled={rows.length === 0 || tooMany}
          loading={send.isPending}
          onClick={() => {
            remember(key, columns);
            send.mutate({ fileName: fileName.slice(0, 200), rows }, { onSuccess: onDone });
          }}
        >
          {t('sales.file.import', { count: rows.length })}
        </Button>
        <Button onClick={onCancel} disabled={send.isPending}>
          {t('common.cancel')}
        </Button>
      </div>
    </>
  );
}

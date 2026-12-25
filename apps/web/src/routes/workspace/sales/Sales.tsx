import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { IconReceiptEuro } from '@tabler/icons-react';
import { decodeCsv, parseCsv } from '@showflow/shared';
import { Alert, Badge, Button, EmptyState } from '@showflow/ui';

import { useReviewSale, useSaleImports, useSaleReviews, useUndoImport } from '../../../api/hooks';
import type { SaleImport, SaleImportResult, SaleReview } from '../../../api/types';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { DataTable, type Column } from '../../../components/DataTable';
import { errorMessage } from '../../../components/errors';
import { Page } from '../../../components/Page';
import { QueryState } from '../../../components/QueryState';
import { formatCurrency, formatDate, formatDateTime, formatNumber } from '../../../i18n/format';
import { LeadStatusChip } from '../leads/LeadBits';
import { ImportFile } from './ImportFile';
import { SalesWebhook } from './SalesWebhook';
import styles from './sales.module.css';

const MAX_FILE_BYTES = 5 * 1024 * 1024;

/** Import of the store's sales: file, unclear matches and history. */
export function Sales() {
  const { t } = useTranslation();
  const [file, setFile] = useState<{ name: string; table: string[][] } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [result, setResult] = useState<SaleImportResult | null>(null);

  const choose = async (chosen: File) => {
    setResult(null);
    setFile(null);
    setFileError(null);
    if (chosen.size > MAX_FILE_BYTES) return setFileError(t('sales.file.tooLarge'));
    try {
      const table = parseCsv(decodeCsv(new Uint8Array(await chosen.arrayBuffer())));
      if (table.length < 2) return setFileError(t('sales.file.empty'));
      setFile({ name: chosen.name, table });
    } catch {
      setFileError(t('sales.file.unreadable'));
    }
  };

  return (
    <Page title={t('nav.sales')} icon={<IconReceiptEuro size={16} stroke={1.75} />}>
      <div className={styles.page}>
        <Section title={t('sales.file.title')}>
          {file ? (
            <ImportFile
              key={file.name}
              fileName={file.name}
              table={file.table}
              onCancel={() => setFile(null)}
              onDone={(done) => {
                setFile(null);
                setResult(done);
              }}
            />
          ) : (
            <>
              <p className={styles.muted}>{t('sales.file.hint')}</p>
              <label className={styles.file}>
                <span>{t('sales.file.choose')}</span>
                <input
                  type="file"
                  accept=".csv,.txt,text/csv"
                  onChange={(e) => {
                    const chosen = e.target.files?.[0];
                    // The same file can be chosen again after it was corrected.
                    if (chosen) void choose(chosen).finally(() => (e.target.value = ''));
                  }}
                />
              </label>
              {fileError && <Alert tone="error">{fileError}</Alert>}
              {result && (
                <Alert tone="success" title={t('sales.result.title')}>
                  {t('sales.result.text', {
                    created: formatNumber(result.created),
                    updated: formatNumber(result.updated),
                    matched: formatNumber(result.matched),
                    unmatched: formatNumber(result.unmatched),
                    review: formatNumber(result.review),
                  })}
                </Alert>
              )}
            </>
          )}
        </Section>
        <Reviews />
        <History />
        <Section title={t('sales.webhook.title')}>
          <SalesWebhook />
        </Section>
      </div>
    </Page>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className={styles.section} aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

const euro = (cents: number) => formatCurrency(cents / 100);
/** A day without a time; noon keeps it on the same date in every zone. */
const day = (isoDay: string) => formatDate(`${isoDay}T12:00:00Z`);

/** Sales whose email and phone belong to different customers. */
function Reviews() {
  const { t } = useTranslation();
  const reviews = useSaleReviews();
  const decide = useReviewSale();
  // Without open cases there is nothing to show; loading errors matter only with the history.
  if (!reviews.data?.total) return null;

  const button = (sale: SaleReview, leadId: string | null, label: ReactNode) => (
    <Button
      size="sm"
      disabled={decide.isPending}
      onClick={() => decide.mutate({ id: sale.id, leadId })}
    >
      {label}
    </Button>
  );

  return (
    <Section title={t('sales.review.title')}>
      <p className={styles.muted}>{t('sales.review.hint')}</p>
      {decide.isError && <Alert tone="error">{errorMessage(t, decide.error)}</Alert>}
      <ul className={styles.reviews}>
        {reviews.data.sales.map((sale) => (
          <li key={sale.id}>
            <p>
              <strong>{sale.orderNo}</strong> · {euro(sale.amountCents)} · {day(sale.soldOn)}{' '}
              {sale.cancelled && <Badge tone="danger">{t('sales.cancelled')}</Badge>}
            </p>
            <ul className={styles.candidates}>
              {sale.candidates.map((lead) => (
                <li key={lead.id}>
                  <span className={styles.candidate}>
                    {[lead.name, lead.email, lead.phone].filter(Boolean).join(' · ')}
                    <span className={styles.muted}>
                      {lead.locationName} · {formatDate(lead.createdAt)}
                    </span>
                  </span>
                  <LeadStatusChip status={lead.status} />
                  {button(sale, lead.id, t('sales.review.choose', { name: lead.name }))}
                </li>
              ))}
            </ul>
            {button(sale, null, t('sales.review.none'))}
          </li>
        ))}
      </ul>
      {reviews.data.total > reviews.data.sales.length && (
        <p className={styles.muted}>
          {t('sales.review.more', { count: reviews.data.total - reviews.data.sales.length })}
        </p>
      )}
    </Section>
  );
}

function History() {
  const { t } = useTranslation();
  const imports = useSaleImports();
  const undo = useUndoImport();
  const [undoing, setUndoing] = useState<SaleImport | null>(null);

  const count = (id: 'created' | 'updated' | 'matched' | 'review'): Column<SaleImport> => ({
    id,
    header: t(`sales.history.${id}`),
    align: 'end',
    cell: (row) => formatNumber(row[id]),
  });
  const columns: Column<SaleImport>[] = [
    { id: 'time', header: t('sales.history.time'), cell: (row) => formatDateTime(row.createdAt) },
    { id: 'file', header: t('sales.history.file'), cell: (row) => row.fileName ?? '–' },
    {
      id: 'by',
      header: t('sales.history.by'),
      muted: true,
      cell: (row) => (row.source === 'webhook' ? 'Webhook' : (row.createdByName ?? '–')),
    },
    count('created'),
    count('updated'),
    count('matched'),
    count('review'),
    {
      id: 'undo',
      header: t('sales.history.action'),
      cell: (row) =>
        row.undoneAt ? (
          <Badge>{t('sales.history.undone')}</Badge>
        ) : row.canUndo ? (
          <Button
            size="sm"
            onClick={() => {
              undo.reset();
              setUndoing(row);
            }}
          >
            {t('sales.undo.button')}
          </Button>
        ) : null,
    },
  ];

  return (
    <Section title={t('sales.history.title')}>
      <QueryState query={imports}>
        {() =>
          imports.data?.length ? (
            <DataTable
              label={t('sales.history.title')}
              data={imports.data}
              columns={columns}
              getRowId={(row) => row.id}
              minWidth={860}
            />
          ) : (
            <EmptyState
              icon={<IconReceiptEuro size={18} />}
              title={t('sales.history.empty')}
              description={t('sales.history.emptyHint')}
            />
          )
        }
      </QueryState>
      <ConfirmDialog
        open={undoing !== null}
        title={t('sales.undo.title')}
        description={t('sales.undo.description')}
        confirmLabel={t('sales.undo.button')}
        pending={undo.isPending}
        error={
          undo.isError
            ? errorMessage(t, undo.error, { not_latest_import: t('sales.undo.notLatest') })
            : null
        }
        onCancel={() => setUndoing(null)}
        onConfirm={() => undoing && undo.mutate(undoing.id, { onSuccess: () => setUndoing(null) })}
      />
    </Section>
  );
}

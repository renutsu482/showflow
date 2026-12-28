import { LEAD_SOURCES_STAFF, type ChannelType, type LeadStatus } from '@showflow/shared';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Badge, StatusChip } from '@showflow/ui';

import type { LeadListItem } from '../../../api/types';
import { formatDate } from '../../../i18n/format';
import styles from './leads.module.css';

export function LeadStatusChip({ status }: { status: LeadStatus }) {
  const { t } = useTranslation();
  return <StatusChip status={status} label={t(`leadStatus.${status}`)} />;
}

/**
 * Staff sources are stored as channel names and are translated; a campaign that happens to
 * use one of these words (another channel type) keeps its own.
 */
export function channelName(t: TFunction, channel: string, types: readonly ChannelType[]) {
  const staff = (LEAD_SOURCES_STAFF as readonly string[]).includes(channel);
  return staff && types.every((type) => type === 'direct') ? t(`leadSource.${channel}`) : channel;
}

/** Channel name with a dot in the channel type's colour. */
export function ChannelLabel({ channel, type }: { channel: string; type: ChannelType }) {
  const { t } = useTranslation();
  return (
    <span className={styles.channel} title={t(`channelType.${type}`)}>
      <span className={styles.channelDot} data-type={type} aria-hidden />
      <span className={styles.ellipsis}>{channelName(t, channel, [type])}</span>
      <span className="sf-visually-hidden">({t(`channelType.${type}`)})</span>
    </span>
  );
}

/** Acknowledged, escalated or still waiting for the branch. */
export function AckBadge({ lead }: { lead: Pick<LeadListItem, 'acknowledgedAt' | 'escalatedAt'> }) {
  const { t } = useTranslation();
  if (lead.acknowledgedAt) return <Badge tone="accent">{t('leads.ack.done')}</Badge>;
  if (lead.escalatedAt) return <Badge tone="danger">{t('leads.ack.escalated')}</Badge>;
  return <Badge tone="warning">{t('leads.ack.open')}</Badge>;
}

export function PreferredTime({
  lead,
}: {
  lead: Pick<LeadListItem, 'preferredDate' | 'timeWindow' | 'preferredTime'>;
}) {
  const { t } = useTranslation();
  if (!lead.preferredDate) {
    // A time of day without a day is still worth showing.
    return <>{lead.timeWindow ? t(`timeWindow.${lead.timeWindow}`) : t('common.notSet')}</>;
  }
  return (
    <>
      {formatDate(`${lead.preferredDate}T12:00:00Z`)}
      {lead.preferredTime && `, ${lead.preferredTime}`}
      {lead.timeWindow && `, ${t(`timeWindow.${lead.timeWindow}`)}`}
    </>
  );
}

/** Name, or a placeholder for masked or empty names. */
export function LeadName({ lead }: { lead: Pick<LeadListItem, 'name' | 'duplicateOfLeadId'> }) {
  const { t } = useTranslation();
  return (
    <span className={styles.nameCell}>
      <span className={styles.ellipsis}>{lead.name || t('common.notSet')}</span>
      {lead.duplicateOfLeadId && (
        <Badge tone="neutral" title={t('leads.repeatHint')}>
          {t('leads.repeat')}
        </Badge>
      )}
    </span>
  );
}

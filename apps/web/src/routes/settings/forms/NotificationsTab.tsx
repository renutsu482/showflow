import { MAX_FORM_RECIPIENTS, STANDARD_MAIL, type FormMail } from '@showflow/shared';
import { Checkbox, FormStack, Spinner } from '@showflow/ui';
import type { UseQueryResult } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

import type { FormNotifications } from '../../../api/types';
import { can } from '../../../auth/access';
import { useSession } from '../../../auth/guards';
import { QueryState } from '../../../components/QueryState';
import settings from '../settings.module.css';
import type { Draft } from './draft';
import styles from './editor.module.css';
import { LocalInput } from './FieldSettings';

/** Who is told about a request, who else gets a copy, and the customer's email. */
export function NotificationsTab({
  query,
  draft,
  canEdit,
  onChange,
}: {
  query: UseQueryResult<FormNotifications>;
  draft: Draft;
  canEdit: boolean;
  /** The key joins changes of one setting to one undo step. */
  onChange: (patch: Partial<Draft>, key: string | null) => void;
}) {
  const { t } = useTranslation();
  const { mail } = draft;
  const setMail = (patch: Partial<FormMail>) =>
    onChange({ mail: { ...mail, ...patch } }, `mail.${Object.keys(patch)[0]}`);

  return (
    <div className={styles.webhooksTab}>
      <QueryState query={query}>
        {() =>
          query.data && (
            <>
              <Branches branches={query.data.branches} />
              <Recipients
                eligible={query.data.eligible}
                chosen={draft.recipients}
                canEdit={canEdit}
                onChange={(recipients) => onChange({ recipients }, null)}
              />
            </>
          )
        }
      </QueryState>
      <section className={styles.webhookSection} aria-labelledby="notify-mail">
        <h2 id="notify-mail" className={settings.sectionTitle}>
          {t('forms.notifications.mail')}
        </h2>
        <p className={settings.muted}>{t('forms.notifications.mailHint')}</p>
        <fieldset disabled={!canEdit} className={settings.fieldset}>
          <FormStack>
            <LocalInput
              label={t('forms.notifications.subject')}
              value={mail.subject}
              standard={STANDARD_MAIL.subject}
              maxLength={150}
              onChange={(subject) => setMail({ subject })}
            />
            <LocalInput
              label={t('forms.notifications.text')}
              value={mail.text}
              standard={STANDARD_MAIL.text}
              maxLength={2000}
              long
              onChange={(text) => setMail({ text })}
            />
          </FormStack>
        </fieldset>
        <p className={settings.muted}>{t('forms.notifications.placeholders')}</p>
        <p className={settings.muted}>{t('forms.notifications.languageHint')}</p>
      </section>
    </div>
  );
}

function Branches({ branches }: Pick<FormNotifications, 'branches'>) {
  const { t, i18n } = useTranslation();
  const me = useSession();
  const names = (list: string[]) =>
    new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(list);

  return (
    <section className={styles.notifySection} aria-labelledby="notify-branches">
      <h2 id="notify-branches" className={settings.sectionTitle}>
        {t('forms.notifications.branches')}
      </h2>
      <p className={settings.muted}>{t('forms.notifications.branchesHint')}</p>
      {branches.length === 0 ? (
        <p className={settings.muted}>{t('forms.notifications.noBranches')}</p>
      ) : (
        <ul className={styles.deliveries}>
          {branches.map((branch) => (
            <li key={branch.id}>
              <div className={styles.delivery}>
                <strong>{branch.name}</strong>
                {can(me, ['settings', 'view']) && (
                  <Link
                    to={`/settings/locations?branch=${branch.id}`}
                    aria-label={t('forms.notifications.openBranch', { name: branch.name })}
                  >
                    {t('forms.notifications.open')}
                  </Link>
                )}
              </div>
              <p className={settings.muted}>
                {t(branch.sms ? 'forms.notifications.firstSms' : 'forms.notifications.first', {
                  names: names(branch.first),
                })}
              </p>
              <p className={settings.muted}>
                {branch.then.length > 0
                  ? t('forms.notifications.then', {
                      count: branch.escalationMinutes,
                      names: names(branch.then),
                    })
                  : t('forms.notifications.noContact')}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Recipients({
  eligible,
  chosen,
  canEdit,
  onChange,
}: {
  eligible: FormNotifications['eligible'];
  chosen: string[] | null;
  canEdit: boolean;
  onChange: (recipients: string[]) => void;
}) {
  const { t } = useTranslation();
  if (!chosen) return <Spinner size={18} label={t('common.loading')} />;
  const isChosen = (id: string) => chosen.includes(id);
  const full = eligible.filter((m) => isChosen(m.membershipId)).length >= MAX_FORM_RECIPIENTS;
  // Always in the order of the list, so that a change that was taken back is none.
  const toggle = (id: string) =>
    onChange(
      eligible.map((m) => m.membershipId).filter((m) => (m === id ? !isChosen(m) : isChosen(m))),
    );

  return (
    <section className={styles.webhookSection} aria-labelledby="notify-recipients">
      <h2 id="notify-recipients" className={settings.sectionTitle}>
        {t('forms.notifications.recipients')}
      </h2>
      <p className={settings.muted}>{t('forms.notifications.recipientsHint')}</p>
      <fieldset
        disabled={!canEdit}
        className={settings.fieldset}
        aria-labelledby="notify-recipients"
      >
        <FormStack>
          {eligible.map(({ membershipId, name, allBranches }) => (
            <Checkbox
              key={membershipId}
              label={name}
              description={allBranches ? undefined : t('forms.notifications.ownBranches')}
              checked={isChosen(membershipId)}
              disabled={full && !isChosen(membershipId)}
              onChange={() => toggle(membershipId)}
            />
          ))}
        </FormStack>
      </fieldset>
      {full && (
        <p className={settings.muted}>
          {t('forms.notifications.limit', { count: MAX_FORM_RECIPIENTS })}
        </p>
      )}
    </section>
  );
}

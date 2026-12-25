import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Button,
  Dialog,
  Field,
  FormRow,
  FormStack,
  Input,
  Select,
  Textarea,
} from '@showflow/ui';

import { useCreateFollowUp, useFollowUpAssignees, useUpdateFollowUp } from '../../../api/hooks';
import type { LeadFollowUp } from '../../../api/types';
import { useSession } from '../../../auth/guards';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { errorMessage } from '../../../components/errors';
import { TIME_ZONE } from '../../../i18n/format';
import { addDays, isoDay } from '../../../lib/zoned';
import styles from './followups.module.css';

const SHORTCUTS = [
  ['tomorrow', 1],
  ['threeDays', 3],
  ['week', 7],
] as const;

interface Props {
  lead: { id: string; name: string };
  /** Change this follow-up instead of planning a new one. */
  followUp?: Omit<LeadFollowUp, 'status'>;
  onClose: () => void;
}

export function FollowUpDialog({ lead, followUp, onClose }: Props) {
  const { t } = useTranslation();
  const me = useSession();
  const create = useCreateFollowUp(lead.id);
  const update = useUpdateFollowUp(lead.id);
  const mutation = followUp ? update : create;
  const assignees = useFollowUpAssignees(lead.id);
  const [today] = useState(() => isoDay(new Date(), TIME_ZONE));
  const [initial] = useState({
    dueOn: followUp?.dueOn ?? addDays(today, 1),
    dueTime: followUp?.dueTime ?? '',
    note: followUp?.note ?? '',
    assigneeUserId: followUp ? (followUp.assigneeUserId ?? '') : me.user.id,
  });
  const [form, setForm] = useState(initial);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const changed = (key: keyof typeof initial) => form[key] !== initial[key];
  const dirty = (Object.keys(initial) as (keyof typeof initial)[]).some(changed);
  const requestClose = () => (dirty ? setConfirmDiscard(true) : onClose());
  const formId = 'follow-up-form';

  const dayError = !form.dueOn
    ? t('validation.required')
    : form.dueOn < today && (!followUp || changed('dueOn'))
      ? t('followUps.inPast')
      : undefined;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (dayError) return;
    if (followUp && !dirty) return onClose();
    const done = { onSuccess: onClose };
    const values = {
      dueOn: form.dueOn,
      dueTime: form.dueTime || null,
      assigneeUserId: form.assigneeUserId || null,
      note: form.note.trim() || null,
    };
    // Only what was changed here, so a dialog that was open for long undoes nothing.
    if (followUp) {
      const changes = Object.fromEntries(
        (Object.keys(values) as (keyof typeof values)[])
          .filter(changed)
          .map((key) => [key, values[key]]),
      );
      update.mutate({ id: followUp.id, ...changes }, done);
    } else create.mutate(values, done);
  };

  // The current person stays selectable while the list loads.
  const people = assignees.data ?? (followUp ? [] : [{ id: me.user.id, name: me.user.name }]);
  const current = followUp?.assigneeUserId;
  const options =
    current && !people.some((p) => p.id === current)
      ? [...people, { id: current, name: followUp.assigneeName ?? t('common.notSet') }]
      : people;

  return (
    <>
      <Dialog
        open
        onClose={requestClose}
        title={followUp ? t('followUps.editTitle') : t('followUps.newTitle')}
        description={lead.name || undefined}
        footer={
          <>
            <Button onClick={requestClose}>{t('common.cancel')}</Button>
            <Button type="submit" form={formId} variant="primary" loading={mutation.isPending}>
              {followUp ? t('common.save') : t('followUps.plan')}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={onSubmit} noValidate>
          <FormStack>
            {mutation.isError && (
              <Alert tone="error">
                {errorMessage(t, mutation.error, {
                  follow_up_exists: t('followUps.exists'),
                  follow_up_closed: t('followUps.closed'),
                  invalid_assignee: t('followUps.invalidAssignee'),
                  due_in_past: t('followUps.inPast'),
                })}
              </Alert>
            )}
            <div className={styles.shortcuts} role="group" aria-label={t('followUps.shortcuts')}>
              {SHORTCUTS.map(([key, days]) => {
                const day = addDays(today, days);
                return (
                  <Button
                    key={key}
                    size="sm"
                    aria-pressed={form.dueOn === day}
                    onClick={() => setForm({ ...form, dueOn: day })}
                  >
                    {t(`followUps.in.${key}`)}
                  </Button>
                );
              })}
            </div>
            <FormRow>
              <Field
                label={t('followUps.day')}
                required
                error={submitted || changed('dueOn') ? dayError : undefined}
              >
                <Input
                  type="date"
                  min={today}
                  value={form.dueOn}
                  onChange={(e) => setForm({ ...form, dueOn: e.target.value })}
                />
              </Field>
              <Field label={t('followUps.time')} hint={t('common.optional')}>
                <Input
                  type="time"
                  step={300}
                  value={form.dueTime}
                  onChange={(e) => setForm({ ...form, dueTime: e.target.value })}
                />
              </Field>
            </FormRow>
            <Field label={t('followUps.assignee')}>
              <Select
                value={form.assigneeUserId}
                options={[
                  { value: '', label: t('followUps.nobody') },
                  ...options.map((p) => ({ value: p.id, label: p.name })),
                ]}
                onChange={(e) => setForm({ ...form, assigneeUserId: e.target.value })}
              />
            </Field>
            {/* Without access to personal data an existing note is not shown, nor replaced. */}
            {(!followUp || me.role?.piiAccess) && (
              <Field label={t('followUps.note')} hint={t('followUps.noteHint')}>
                <Textarea
                  rows={3}
                  maxLength={2000}
                  value={form.note}
                  onChange={(e) => setForm({ ...form, note: e.target.value })}
                />
              </Field>
            )}
          </FormStack>
        </form>
      </Dialog>
      <ConfirmDialog
        open={confirmDiscard}
        title={t('common.discardTitle')}
        description={t('common.discardDescription')}
        confirmLabel={t('common.discard')}
        onCancel={() => setConfirmDiscard(false)}
        onConfirm={onClose}
      />
    </>
  );
}

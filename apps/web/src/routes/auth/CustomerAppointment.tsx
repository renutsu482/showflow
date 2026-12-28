import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { TIME_WINDOWS, type TimeWindow } from '@showflow/shared';
import { branchClock, branchDate, branchDateTime } from '@showflow/shared/branch';
import { Alert, Button, Field, FormStack, Input, Select, Textarea } from '@showflow/ui';

import { isApiError } from '../../api/client';
import { useAnswerAppointment, useAppointmentLink } from '../../api/hooks';
import { errorMessage } from '../../components/errors';
import { FullPageLoader } from '../../components/FullPage';
import { suggestLanguage } from '../../i18n';
import { isoDay } from '../../lib/zoned';
import { AuthLayout } from './AuthLayout';
import styles from './AuthLayout.module.css';

/**
 * Opened by a customer from an appointment email, without signing in. Nothing changes until
 * they press a button, because mail scanners open links too.
 */
export function CustomerAppointment() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const link = useAppointmentLink(token);
  const answer = useAnswerAppointment(token);
  const [step, setStep] = useState<'cancel' | 'reschedule' | null>(null);
  const content = useRef<HTMLDivElement>(null);
  /** The pressed button disappears; keep the keyboard and screen readers in place. */
  const go = (next: typeof step) => {
    setStep(next);
    content.current?.focus();
  };
  const [day, setDay] = useState('');
  const [timeWindow, setTimeWindow] = useState<TimeWindow | ''>('');
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const data = link.data;
  const locale = data?.locale;
  useEffect(() => void suggestLanguage(locale), [locale]);

  if (token && link.isPending) return <FullPageLoader />;

  const error = answer.error ?? link.error;
  if (!data || isApiError(error, 410) || isApiError(error, 404)) {
    return (
      <AuthLayout brand={data?.tenantName ?? ''} title={t('customerAppointment.title')}>
        <Alert tone="error">
          {isApiError(error, 410)
            ? t('customerAppointment.over')
            : !token || isApiError(error, 404) || isApiError(error, 400)
              ? t('customerAppointment.invalid')
              : errorMessage(t, error)}
        </Alert>
      </AuthLayout>
    );
  }

  const start = new Date(data.startsAt);
  const today = isoDay(new Date(), data.timezone);
  const onDone = { onSettled: () => go(null) };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (!day || day < today) return;
    answer.mutate(
      {
        startsAt: data.startsAt,
        wish: { day, timeWindow: timeWindow || null, message: message.trim() || null },
      },
      onDone,
    );
  };
  const back = (
    <Button
      fullWidth
      disabled={answer.isPending}
      onClick={() => {
        answer.reset();
        go(null);
      }}
    >
      {t('customerAppointment.back')}
    </Button>
  );

  return (
    <AuthLayout brand={data.tenantName} title={t('customerAppointment.title')}>
      <div ref={content} tabIndex={-1} className={styles.content}>
        <FormStack>
          <dl className={styles.facts}>
            <dt>{t('customerAppointment.time')}</dt>
            <dd>
              {branchDateTime(start, data.timezone, data.country)}–
              {branchClock(new Date(data.endsAt), data.timezone, data.country)}
            </dd>
            <dt>{t('ack.branch')}</dt>
            <dd>
              {data.locationName}
              {data.address && <br />}
              {data.address}
            </dd>
          </dl>
          {data.cancelled ? (
            <Alert tone="success">{t('customerAppointment.cancelled')}</Alert>
          ) : (
            <>
              {data.wish && step !== 'reschedule' && (
                <Alert tone="success">
                  {t('customerAppointment.requested', {
                    time: [
                      branchDate(data.wish.day, data.country),
                      data.wish.timeWindow && t(`timeWindow.${data.wish.timeWindow}`),
                    ]
                      .filter(Boolean)
                      .join(', '),
                  })}
                </Alert>
              )}
              {answer.isError && (
                <Alert tone="error">
                  {errorMessage(t, answer.error, {
                    appointment_moved: t('customerAppointment.moved'),
                  })}
                </Alert>
              )}
              {step === null && (
                <>
                  <Button variant="primary" fullWidth onClick={() => go('reschedule')}>
                    {t('customerAppointment.reschedule')}
                  </Button>
                  <Button fullWidth onClick={() => go('cancel')}>
                    {t('customerAppointment.cancel')}
                  </Button>
                </>
              )}
              {step === 'cancel' && (
                <>
                  <p className={styles.text}>{t('customerAppointment.cancelExplain')}</p>
                  <Button
                    variant="danger"
                    fullWidth
                    loading={answer.isPending}
                    onClick={() => answer.mutate({ startsAt: data.startsAt }, onDone)}
                  >
                    {t('customerAppointment.cancelConfirm')}
                  </Button>
                  {back}
                </>
              )}
              {step === 'reschedule' && (
                <form onSubmit={onSubmit} noValidate>
                  <FormStack>
                    <p className={styles.text}>{t('customerAppointment.rescheduleExplain')}</p>
                    <Field
                      label={t('customerAppointment.day')}
                      required
                      error={
                        !submitted
                          ? undefined
                          : !day
                            ? t('validation.required')
                            : day < today
                              ? t('customerAppointment.dayInPast')
                              : undefined
                      }
                    >
                      <Input
                        type="date"
                        min={today}
                        value={day}
                        onChange={(e) => setDay(e.target.value)}
                      />
                    </Field>
                    <Field label={t('customerAppointment.timeWindow')}>
                      <Select
                        value={timeWindow}
                        placeholder={t('customerAppointment.anyTime')}
                        options={TIME_WINDOWS.map((w) => ({
                          value: w,
                          label: t(`timeWindow.${w}`),
                        }))}
                        onChange={(e) => setTimeWindow(e.target.value as TimeWindow | '')}
                      />
                    </Field>
                    <Field label={t('customerAppointment.message')}>
                      <Textarea
                        rows={3}
                        maxLength={1000}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                      />
                    </Field>
                    <Button type="submit" variant="primary" fullWidth loading={answer.isPending}>
                      {t('customerAppointment.send')}
                    </Button>
                    {back}
                  </FormStack>
                </form>
              )}
            </>
          )}
        </FormStack>
      </div>
    </AuthLayout>
  );
}

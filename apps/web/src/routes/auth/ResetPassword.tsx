import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Field, FormStack, Input } from '@showflow/ui';

import { useResetPassword } from '../../api/hooks';
import { isApiError } from '../../api/client';
import { errorMessage } from '../../components/errors';
import { AuthLayout } from './AuthLayout';
import { passwordErrors } from './passwordRules';

export function ResetPassword() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const reset = useResetPassword();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const errors = passwordErrors(t, password, confirm);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (errors.password || errors.confirm) return;
    reset.mutate({ token, password });
  };

  const invalidLink = !token || isApiError(reset.error, 400, 'invalid_token');

  return (
    <AuthLayout
      title={t('auth.reset.title')}
      footer={<Link to="/login">{t('auth.backToLogin')}</Link>}
    >
      {reset.isSuccess ? (
        <Alert tone="success">{t('auth.reset.done')}</Alert>
      ) : invalidLink ? (
        <FormStack>
          <Alert tone="error">{t('auth.reset.invalid')}</Alert>
          <Link to="/forgot-password">{t('auth.reset.requestNew')}</Link>
        </FormStack>
      ) : (
        <form onSubmit={onSubmit} noValidate>
          <FormStack>
            {reset.isError && <Alert tone="error">{errorMessage(t, reset.error)}</Alert>}
            <Field
              label={t('auth.reset.password')}
              required
              hint={t('validation.passwordLength', { min: 10 })}
              error={submitted ? errors.password : undefined}
            >
              <Input
                type="password"
                autoComplete="new-password"
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <Field
              label={t('auth.reset.confirm')}
              required
              error={submitted ? errors.confirm : undefined}
            >
              <Input
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </Field>
            <Button type="submit" variant="primary" fullWidth loading={reset.isPending}>
              {t('auth.reset.submit')}
            </Button>
          </FormStack>
        </form>
      )}
    </AuthLayout>
  );
}

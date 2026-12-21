import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Field, FormStack, Input } from '@showflow/ui';

import { useLogin, useMe } from '../../api/hooks';
import { safeNextPath } from '../../auth/access';
import { errorMessage } from '../../components/errors';
import { AuthLayout } from './AuthLayout';

export function Login() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const me = useMe();
  const login = useLogin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const next = safeNextPath(params.get('next'));

  if (me.data?.tenant && !login.isPending && !login.isSuccess) {
    return <Navigate to={next} replace />;
  }

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    login.mutate(
      { email: email.trim(), password },
      { onSuccess: () => void navigate(next, { replace: true }) },
    );
  };

  return (
    <AuthLayout
      title={t('auth.login.title')}
      subtitle={t('auth.login.subtitle')}
      footer={<Link to="/forgot-password">{t('auth.login.forgot')}</Link>}
    >
      <form onSubmit={onSubmit}>
        <FormStack>
          {login.isError && (
            <Alert tone="error">
              {errorMessage(t, login.error, {
                invalid_credentials: t('auth.login.invalid'),
                forbidden: t('auth.login.noMembership'),
              })}
            </Alert>
          )}
          <Field label={t('auth.email')} required>
            <Input
              type="email"
              autoComplete="username"
              inputMode="email"
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label={t('auth.password')} required>
            <Input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Button type="submit" variant="primary" fullWidth loading={login.isPending}>
            {t('auth.login.submit')}
          </Button>
        </FormStack>
      </form>
    </AuthLayout>
  );
}

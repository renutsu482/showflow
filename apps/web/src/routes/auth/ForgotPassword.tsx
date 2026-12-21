import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Field, FormStack, Input } from '@showflow/ui';

import { useForgotPassword } from '../../api/hooks';
import { errorMessage } from '../../components/errors';
import { AuthLayout } from './AuthLayout';

export function ForgotPassword() {
  const { t } = useTranslation();
  const forgot = useForgotPassword();
  const [email, setEmail] = useState('');

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    forgot.mutate(email.trim());
  };

  return (
    <AuthLayout
      title={t('auth.forgot.title')}
      subtitle={t('auth.forgot.subtitle')}
      footer={<Link to="/login">{t('auth.backToLogin')}</Link>}
    >
      {forgot.isSuccess ? (
        <Alert tone="success">{t('auth.forgot.sent')}</Alert>
      ) : (
        <form onSubmit={onSubmit}>
          <FormStack>
            {forgot.isError && <Alert tone="error">{errorMessage(t, forgot.error)}</Alert>}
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
            <Button type="submit" variant="primary" fullWidth loading={forgot.isPending}>
              {t('auth.forgot.submit')}
            </Button>
          </FormStack>
        </form>
      )}
    </AuthLayout>
  );
}

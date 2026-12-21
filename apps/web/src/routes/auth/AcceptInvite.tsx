import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Alert, Button, Field, FormStack, Input, Spinner } from '@showflow/ui';

import { useAcceptInvitation, useInvitationPreview } from '../../api/hooks';
import { errorMessage } from '../../components/errors';
import { roleName } from '../../components/roleName';
import { formatDateTime } from '../../i18n/format';
import { suggestLanguage } from '../../i18n';
import { AuthLayout } from './AuthLayout';
import { passwordErrors } from './passwordRules';

export function AcceptInvite() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const preview = useInvitationPreview(token);
  const invitation = preview.data;

  useEffect(() => {
    if (invitation) void suggestLanguage(invitation.locale);
  }, [invitation]);

  const invalid = !token || preview.isError;

  return (
    <AuthLayout
      title={t('auth.invite.title')}
      subtitle={
        invitation
          ? t('auth.invite.intro', {
              tenant: invitation.tenantName,
              role: roleName(t, invitation.role),
            })
          : undefined
      }
      footer={<Link to="/login">{t('auth.backToLogin')}</Link>}
    >
      {invalid ? (
        <Alert tone="error">
          {token
            ? errorMessage(t, preview.error, {
                not_found: t('auth.invite.invalid'),
                validation_error: t('auth.invite.invalid'),
              })
            : t('auth.invite.invalid')}
        </Alert>
      ) : !invitation ? (
        <Spinner size={18} label={t('common.loading')} />
      ) : (
        <AcceptForm
          token={token}
          email={invitation.email}
          accountExists={invitation.accountExists}
          expiresAt={invitation.expiresAt}
        />
      )}
    </AuthLayout>
  );
}

function AcceptForm({
  token,
  email,
  accountExists,
  expiresAt,
}: {
  token: string;
  email: string;
  accountExists: boolean;
  expiresAt: string;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const accept = useAcceptInvitation(token);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const rules = passwordErrors(t, password, confirm);
  const errors = accountExists
    ? { password: password ? undefined : t('validation.required') }
    : {
        name: name.trim() ? undefined : t('validation.required'),
        password: rules.password,
        confirm: rules.confirm,
      };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean)) return;
    accept.mutate(accountExists ? { password } : { name: name.trim(), password }, {
      onSuccess: () => void navigate('/', { replace: true }),
    });
  };

  const show = (message: string | undefined) => (submitted ? message : undefined);

  return (
    <form onSubmit={onSubmit} noValidate>
      <FormStack>
        <Alert tone="info">
          {t('auth.invite.validUntil', { date: formatDateTime(expiresAt) })}
        </Alert>
        {accept.isError && (
          <Alert tone="error">
            {errorMessage(t, accept.error, {
              invalid_credentials: t('auth.invite.wrongPassword'),
              already_member: t('auth.invite.alreadyMember'),
              not_found: t('auth.invite.invalid'),
            })}
          </Alert>
        )}
        <Field label={t('auth.email')}>
          <Input type="email" value={email} readOnly disabled autoComplete="username" />
        </Field>
        {accountExists ? (
          <>
            <p>{t('auth.invite.existingAccount', { email })}</p>
            <Field label={t('auth.invite.currentPassword')} required error={show(errors.password)}>
              <Input
                type="password"
                autoComplete="current-password"
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
          </>
        ) : (
          <>
            <Field label={t('auth.invite.name')} required error={show(errors.name)}>
              <Input
                autoComplete="name"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
            <Field
              label={t('auth.invite.newPassword')}
              required
              hint={t('validation.passwordLength', { min: 10 })}
              error={show(errors.password)}
            >
              <Input
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <Field label={t('auth.invite.confirm')} required error={show(errors.confirm)}>
              <Input
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </Field>
          </>
        )}
        <Button type="submit" variant="primary" fullWidth loading={accept.isPending}>
          {t('auth.invite.submit')}
        </Button>
      </FormStack>
    </form>
  );
}

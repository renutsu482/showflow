import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { IconShieldLock } from '@tabler/icons-react';
import { MODULES, type AccessLevel } from '@showflow/shared';
import { Alert, Badge, TBody, THead, Table, Td, Th, Tr, type Tone } from '@showflow/ui';

import { useMembers, useRoles } from '../../api/hooks';
import { can } from '../../auth/access';
import { useSession } from '../../auth/guards';
import { formatNumber } from '../../i18n/format';
import { Page } from '../../components/Page';
import { QueryState } from '../../components/QueryState';
import { roleName } from '../../components/roleName';
import styles from './settings.module.css';

const ACCESS_TONE: Record<AccessLevel, Tone> = { none: 'neutral', view: 'info', edit: 'accent' };

/** Read-only permission matrix; editing roles comes in a later phase. */
export function Roles() {
  const { t } = useTranslation();
  const me = useSession();
  const roles = useRoles();
  // Who holds a role is user data; the row shows only with access to it.
  const canSeeUsers = can(me, ['users', 'view']);
  const members = useMembers(canSeeUsers);

  return (
    <Page title={t('roles.title')} icon={<IconShieldLock size={16} stroke={1.75} />}>
      <div className={styles.notice}>
        <Alert tone="info">
          {t('roles.readOnlyNotice')}{' '}
          {canSeeUsers && <Link to="/settings/users">{t('roles.toUsers')}</Link>}
        </Alert>
      </div>
      <QueryState query={roles}>
        {() => {
          const list = roles.data ?? [];
          return (
            <Table label={t('roles.matrix')} minWidth={160 + list.length * 140}>
              <THead>
                <Tr>
                  <Th>{t('roles.module')}</Th>
                  {list.map((role) => (
                    <Th key={role.id}>
                      <span className={styles.nameCell}>
                        {roleName(t, role)}
                        {!role.isSystem && <Badge>{t('roles.custom')}</Badge>}
                        {role.id === me.role?.id && <Badge tone="accent">{t('roles.yours')}</Badge>}
                      </span>
                    </Th>
                  ))}
                </Tr>
              </THead>
              <TBody>
                {members.data && (
                  <Tr>
                    <Th scope="row">{t('roles.members')}</Th>
                    {list.map((role) => (
                      <Td key={role.id}>
                        {formatNumber(members.data.filter((m) => m.roleId === role.id).length)}
                      </Td>
                    ))}
                  </Tr>
                )}
                {MODULES.map((module) => (
                  <Tr key={module}>
                    <Th scope="row">{t(`modules.${module}`)}</Th>
                    {list.map((role) => {
                      const level = role.permissions[module];
                      return (
                        <Td key={role.id}>
                          <Badge tone={ACCESS_TONE[level]}>{t(`access.${level}`)}</Badge>
                        </Td>
                      );
                    })}
                  </Tr>
                ))}
                <Tr>
                  <Th scope="row">{t('roles.piiAccess')}</Th>
                  {list.map((role) => (
                    <Td key={role.id}>
                      <Badge tone={role.piiAccess ? 'accent' : 'neutral'}>
                        {role.piiAccess ? t('roles.piiVisible') : t('roles.piiMasked')}
                      </Badge>
                    </Td>
                  ))}
                </Tr>
                <Tr>
                  <Th scope="row">{t('roles.locationScope')}</Th>
                  {list.map((role) => (
                    <Td key={role.id}>
                      {role.locationScoped ? t('roles.scopeAssigned') : t('roles.scopeAll')}
                    </Td>
                  ))}
                </Tr>
              </TBody>
            </Table>
          );
        }}
      </QueryState>
    </Page>
  );
}

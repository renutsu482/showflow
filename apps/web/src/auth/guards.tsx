import { useState, type ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';

import { useMe } from '../api/hooks';
import type { Me } from '../api/types';
import { FullPageError, FullPageLoader } from '../components/FullPage';
import { Forbidden } from '../routes/status';
import { can, type AccessRule } from './access';

/** Signed-in area: redirects to the login page and keeps the target as ?next. */
export function RequireAuth() {
  const me = useMe();
  const location = useLocation();

  if (me.isPending) return <FullPageLoader />;
  if (me.isError) return <FullPageError onRetry={() => void me.refetch()} />;
  if (!me.data || !me.data.tenant) {
    const next = `${location.pathname}${location.search}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  return <Outlet />;
}

/**
 * The signed-in user inside RequireAuth. On sign-out the session becomes null and components
 * below RequireAuth can render once more before its redirect unmounts them; they keep the last
 * known session for that render instead of crashing.
 */
export function useSession(): Me {
  const { data } = useMe();
  const [last, setLast] = useState(data);
  if (data && data !== last) setLast(data);
  const me = data ?? last;
  if (!me) throw new Error('useSession must be used below RequireAuth');
  return me;
}

export function RequirePermission({
  anyOf,
  children,
}: {
  anyOf: AccessRule[];
  children: ReactNode;
}) {
  const me = useSession();
  return can(me, ...anyOf) ? children : <Forbidden />;
}

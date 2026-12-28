import type { ReactNode } from 'react';
import { createBrowserRouter, type RouteObject } from 'react-router';

import { RequireAuth, RequirePermission } from './auth/guards';
import { AppLayout } from './layout/AppLayout';
import { navItem } from './navigation';
import { AcceptInvite } from './routes/auth/AcceptInvite';
import { Acknowledge } from './routes/auth/Acknowledge';
import { CustomerAppointment } from './routes/auth/CustomerAppointment';
import { ForgotPassword } from './routes/auth/ForgotPassword';
import { Login } from './routes/auth/Login';
import { ResetPassword } from './routes/auth/ResetPassword';
import { AuditLog } from './routes/settings/AuditLog';
import { Forms } from './routes/settings/Forms';
import { FormEditor } from './routes/settings/forms/FormEditor';
import { Locations } from './routes/settings/Locations';
import { Roles } from './routes/settings/Roles';
import { Users } from './routes/settings/Users';
import { NotFound } from './routes/status';
import { Appointments } from './routes/workspace/appointments/Appointments';
import { FollowUps } from './routes/workspace/followups/FollowUps';
import { Home } from './routes/workspace/Home';
import { Leads } from './routes/workspace/leads/Leads';
import { Overview } from './routes/workspace/overview/Overview';
import { Reports } from './routes/workspace/reports/Reports';
import { Sales } from './routes/workspace/sales/Sales';
import { ModulePlaceholder } from './routes/workspace/ModulePlaceholder';

/** A route guarded by the same access rules as its navigation entry. */
function guarded(id: string, element: ReactNode): RouteObject {
  const item = navItem(id);
  return {
    path: item.path.slice(1),
    element: <RequirePermission item={item}>{element}</RequirePermission>,
  };
}

export const routes: RouteObject[] = [
  { path: '/login', element: <Login /> },
  { path: '/forgot-password', element: <ForgotPassword /> },
  { path: '/reset-password', element: <ResetPassword /> },
  { path: '/invite', element: <AcceptInvite /> },
  { path: '/ack', element: <Acknowledge /> },
  { path: '/termin', element: <CustomerAppointment /> },
  // Component gallery for development. import.meta.env.DEV is false in
  // production builds, so the route and its chunk are removed entirely.
  ...(import.meta.env.DEV
    ? [
        {
          path: '/dev/ui',
          lazy: () => import('./routes/dev/UiGallery').then((m) => ({ Component: m.UiGallery })),
        },
      ]
    : []),
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <Home /> },
          guarded('overview', <Overview />),
          guarded('leads', <Leads />),
          guarded('appointments', <Appointments />),
          guarded('sales', <Sales />),
          guarded('followups', <FollowUps />),
          guarded('reports', <Reports />),
          guarded('locations', <Locations />),
          guarded('users', <Users />),
          guarded('roles', <Roles />),
          guarded('forms', <Forms />),
          { ...guarded('forms', <FormEditor />), path: 'settings/forms/:id' },
          guarded('adAccounts', <ModulePlaceholder id="adAccounts" />),
          guarded('auditLog', <AuditLog />),
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
];

export const createRouter = () => createBrowserRouter(routes);

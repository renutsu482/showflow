import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import helmet from 'helmet';

import { createHttpLogger } from './lib/logger.js';
import { sessionMiddleware } from './middleware/auth.js';
import {
  auditContextMiddleware,
  errorHandler,
  notFoundHandler,
  originCheck,
} from './middleware/request.js';
import { ackRouter } from './modules/ack.js';
import { appointmentLinkRouter } from './modules/appointment-link.js';
import { appointmentsRouter } from './modules/appointments.js';
import { auditLogRouter } from './modules/audit-log.js';
import { authRouter } from './modules/auth.js';
import { followUpsRouter } from './modules/follow-ups.js';
import { invitationsRouter } from './modules/invitations.js';
import { leadsRouter } from './modules/leads.js';
import { overviewRouter } from './modules/overview.js';
import { reportsRouter } from './modules/reports.js';
import { locationsRouter } from './modules/locations.js';
import { membersRouter } from './modules/members.js';
import { rolesRouter } from './modules/roles.js';
import { formNotificationsRouter } from './modules/form-notifications.js';
import { FORM_CODE_PATH, formCodeRouter } from './modules/form-code.js';
import { formsRouter } from './modules/forms.js';
import { SALES_IMPORT_PATH, salesRouter } from './modules/sales.js';
import { SALES_HOOK_PATH, salesWebhookRouter } from './modules/sales-webhook.js';
import { webhooksRouter } from './modules/webhooks.js';
import { widgetRouter } from './modules/widget.js';
import { healthRouter, readyRouter } from './routes/health.js';
import type { AppDeps } from './types.js';

export function createApp(deps: AppDeps): Express {
  const { env } = deps;
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);

  app.use(createHttpLogger(deps.logger));
  app.use(helmet());
  const json = express.json({ limit: '100kb' });
  // Sales imports and form code are larger; their routes read the body after checking permissions.
  const large = new Set([SALES_IMPORT_PATH, SALES_HOOK_PATH]);
  app.use((req, res, next) =>
    large.has(req.path) || FORM_CODE_PATH.test(req.path) ? next() : json(req, res, next),
  );
  app.use(cookieParser());
  app.use(auditContextMiddleware);

  app.use(healthRouter({ version: env.APP_VERSION }));
  app.use(readyRouter(deps.db));
  // Public widget endpoints: called from customer websites, without a session.
  app.use(widgetRouter(deps));
  // Called by the store's ERP system with a key instead of a session.
  app.use(salesWebhookRouter(deps));

  app.use(originCheck(env.ALLOWED_ORIGINS));
  app.use(sessionMiddleware(deps));

  app.use(ackRouter(deps));
  app.use(appointmentLinkRouter(deps));
  app.use(authRouter(deps));
  app.use(invitationsRouter(deps));
  app.use(membersRouter(deps));
  app.use(rolesRouter(deps));
  app.use(locationsRouter(deps));
  app.use(formsRouter(deps));
  app.use(formCodeRouter(deps));
  app.use(formNotificationsRouter(deps));
  app.use(webhooksRouter(deps));
  app.use(auditLogRouter(deps));
  app.use(leadsRouter(deps));
  app.use(appointmentsRouter(deps));
  app.use(followUpsRouter(deps));
  app.use(overviewRouter(deps));
  app.use(reportsRouter(deps));
  app.use(salesRouter(deps));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

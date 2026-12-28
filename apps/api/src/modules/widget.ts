import { basename, join } from 'node:path';

import { leadIntakeBodySchema, localeSchema, normalizeOrigin } from '@showflow/shared';
import express, { Router, type Request, type Response } from 'express';

import { withContext } from '../db/client.js';
import { QUEUES } from '../jobs/queue.js';
import { AppError, notFound } from '../lib/errors.js';
import { limiter } from '../lib/http.js';
import { truncateIp } from '../lib/ip.js';
import type { AppDeps } from '../types.js';
import {
  findWidgetForm,
  formCode,
  formSurroundings,
  photoOrigins,
  type WidgetForm,
} from '../widget/forms.js';
import { createLeadFromWidget } from '../widget/intake.js';
import { assetVersion, customCsp, customPage, frameCsp, framePage } from '../widget/page.js';
import { checkFormToken, renewFormToken } from '../widget/token.js';

const originNotAllowed = () =>
  new AppError(403, 'origin_not_allowed', 'This website may not embed the form');

const localeOf = (value: unknown) => localeSchema.catch('de').parse(value);

/** Same answer as a stored request, so bots learn nothing from it. */
const received = (res: Response) => res.status(201).json({ status: 'received' });

/**
 * Public endpoints of the embeddable widget. Mounted before the origin check
 * and the session middleware: they are called from customer websites and never
 * use a session.
 */
export function widgetRouter(deps: AppDeps): Router {
  const { db, env } = deps;
  const router = Router();
  const assetsDir = env.WIDGET_ASSETS_DIR;
  const version = assetVersion(assetsDir);
  const tokenLimits = {
    minAgeMs: env.INTAKE_MIN_SUBMIT_SECONDS * 1000,
    maxAgeMs: env.INTAKE_MAX_FORM_AGE_HOURS * 3_600_000,
  };

  const activeForm = async (key: string): Promise<WidgetForm> => {
    const form = await findWidgetForm(db, key);
    if (!form || !form.active) throw notFound();
    return form;
  };

  const isAllowed = (form: WidgetForm, origin: unknown) => {
    const normalized = typeof origin === 'string' ? normalizeOrigin(origin) : null;
    return normalized !== null && form.allowedOrigins.includes(normalized);
  };

  // Loader script, embedded by customer websites.
  router.get('/widget.js', (_req, res, next) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.sendFile('widget.js', { root: assetsDir }, (err) => {
      if (err) next(notFound());
    });
  });

  router.use(
    '/widget/assets',
    express.static(join(assetsDir, 'assets'), {
      maxAge: '5m',
      index: false,
      setHeaders: (res, path) => {
        // The page that loads it has an opaque origin, see customCsp.
        if (basename(path) === 'bridge.js') {
          res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        }
      },
    }),
  );

  // Form page, shown in the iframe. frame-ancestors limits where it may be embedded.
  const sendFrame = (req: Request, res: Response, title: string, origins: string[]) => {
    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Security-Policy', frameCsp(origins));
    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send(framePage({ locale: localeOf(req.query.lang), title, version }));
  };

  router.get('/widget/f/:key', async (req, res) => {
    const form = await activeForm(req.params.key);
    sendFrame(req, res, form.tenantName, form.allowedOrigins);
  });

  // The same page without a form: the form editor sends it the unsaved one.
  router.get('/widget/preview/form', (req, res) => {
    sendFrame(req, res, 'Preview', env.ALLOWED_ORIGINS);
  });

  /** The page inside the form page that runs the code of a custom form. */
  const sendCustom = (req: Request, res: Response, ancestors: string[], images: string[]) => {
    const apiOrigin = new URL(env.PUBLIC_API_URL).origin;
    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Security-Policy', customCsp({ ancestors, apiOrigin, images }));
    res.setHeader('Cache-Control', 'no-store');
    const scriptUrl = `${env.PUBLIC_API_URL}/widget/assets/bridge.js?v=${version}`;
    res.type('html').send(customPage({ locale: localeOf(req.query.lang), scriptUrl }));
  };

  router.get('/widget/f/:key/custom', async (req, res) => {
    const form = await activeForm(req.params.key);
    if (!form.custom) throw notFound();
    const images = await withContext(db, { tenantId: form.tenantId }, (tx) =>
      photoOrigins(tx, form.tenantId),
    );
    sendCustom(req, res, form.allowedOrigins, images);
  });

  // The editor's branches can have any photo, and nothing here belongs to a tenant.
  router.get('/widget/preview/custom', (req, res) => {
    sendCustom(req, res, env.ALLOWED_ORIGINS, ['https:']);
  });

  router.get('/widget/f/:key/config', async (req, res) => {
    const form = await activeForm(req.params.key);
    if (!isAllowed(form, req.query.origin)) throw originNotAllowed();
    const locale = localeOf(req.query.lang);
    const tenant = { id: form.tenantId, name: form.tenantName };
    const content = await withContext(db, { tenantId: form.tenantId }, async (tx) => ({
      ...(await formSurroundings(tx, tenant, locale, form.custom)),
      ...(form.custom && { code: await formCode(tx, form.id) }),
    }));
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      token: renewFormToken(env.FORM_TOKEN_SECRET, req.params.key, req.query.token, tokenLimits),
      ...content,
      fields: form.fields,
      texts: form.texts,
      accentColor: form.accentColor,
      design: form.design,
      thanks: form.thanks,
      privacyPolicyUrl: form.privacyPolicyUrl,
    });
  });

  const perIp = limiter({ windowMinutes: 10, limit: env.INTAKE_RATE_LIMIT_PER_IP });
  const perForm = limiter({
    windowMinutes: 60,
    limit: env.INTAKE_RATE_LIMIT_PER_FORM,
    keyGenerator: (req: Request) => `form:${String(req.params.key)}`,
  });

  router.post('/widget/f/:key/leads', perIp, perForm, async (req, res) => {
    const key = String(req.params.key);
    const form = await activeForm(key);
    const body = leadIntakeBodySchema.parse(req.body);
    if (!isAllowed(form, body.parentOrigin)) throw originNotAllowed();

    if (body.website.trim() !== '') {
      req.log.warn({ formId: form.id, reason: 'honeypot' }, 'widget submission discarded');
      received(res);
      return;
    }

    const check = checkFormToken(env.FORM_TOKEN_SECRET, key, body.token, tokenLimits);
    if (!check.ok) {
      if (check.reason === 'too_fast') {
        req.log.warn({ formId: form.id, reason: 'too_fast' }, 'widget submission discarded');
        received(res);
        return;
      }
      throw new AppError(
        400,
        check.reason === 'expired' ? 'form_expired' : 'invalid_token',
        'Please reload the form',
      );
    }

    const result = await createLeadFromWidget(db, form, body, {
      ip: truncateIp(req.ip),
      userAgent: req.get('user-agent')?.slice(0, 500) ?? null,
      duplicateWindowDays: env.DUPLICATE_WINDOW_DAYS,
    });
    req.log.info(
      { formId: form.id, leadId: result.leadId, duplicate: result.duplicateOfLeadId !== null },
      'lead received',
    );
    try {
      await deps.jobs.send(
        QUEUES.dispatch,
        { tenantId: form.tenantId, leadId: result.leadId },
        { singletonKey: result.leadId },
      );
      for (const deliveryId of result.deliveryIds) {
        await deps.jobs.send(
          QUEUES.webhook,
          { tenantId: form.tenantId, deliveryId },
          { singletonKey: deliveryId },
        );
      }
    } catch (err) {
      // The lead is stored; the worker's sweep queues what is missing within a few minutes.
      req.log.error({ err, leadId: result.leadId }, 'could not queue lead jobs');
    }
    received(res);
  });

  return router;
}

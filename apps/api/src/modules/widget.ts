import { join } from 'node:path';

import {
  CONSENT_KINDS,
  leadIntakeBodySchema,
  localeSchema,
  MAX_PREFERRED_DATE_DAYS,
  normalizeOrigin,
  TIME_WINDOWS,
  type Locale,
} from '@showflow/shared';
import { asc, eq } from 'drizzle-orm';
import express, { Router, type Request, type Response } from 'express';

import { withContext } from '../db/client.js';
import { locations } from '../db/schema.js';
import { QUEUES } from '../jobs/queue.js';
import { AppError, notFound } from '../lib/errors.js';
import { limiter } from '../lib/http.js';
import { truncateIp } from '../lib/ip.js';
import type { AppDeps } from '../types.js';
import { addDays, todayIn } from '../widget/dates.js';
import {
  currentConsentTexts,
  findWidgetForm,
  renderConsent,
  type WidgetForm,
} from '../widget/forms.js';
import { createLeadFromWidget } from '../widget/intake.js';
import { assetVersion, frameCsp, framePage } from '../widget/page.js';
import { checkFormToken, renewFormToken } from '../widget/token.js';

const originNotAllowed = () =>
  new AppError(403, 'origin_not_allowed', 'This website may not embed the form');

const localeOf = (value: unknown): Locale => localeSchema.catch('de').parse(value);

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
    express.static(join(assetsDir, 'assets'), { maxAge: '5m', index: false }),
  );

  // Form page, shown in the iframe. frame-ancestors limits where it may be embedded.
  router.get('/widget/f/:key', async (req, res) => {
    const form = await activeForm(req.params.key);
    const locale = localeOf(req.query.lang);
    res.removeHeader('X-Frame-Options');
    res.setHeader('Content-Security-Policy', frameCsp(form.allowedOrigins));
    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send(framePage({ locale, title: form.tenantName, version }));
  });

  router.get('/widget/f/:key/config', async (req, res) => {
    const form = await activeForm(req.params.key);
    if (!isAllowed(form, req.query.origin)) throw originNotAllowed();
    const locale = localeOf(req.query.lang);

    const { branches, consents } = await withContext(
      db,
      { tenantId: form.tenantId },
      async (tx) => ({
        branches: await tx
          .select({ id: locations.id, name: locations.name, city: locations.city })
          .from(locations)
          .where(eq(locations.tenantId, form.tenantId))
          .orderBy(asc(locations.name)),
        consents: await currentConsentTexts(tx, locale),
      }),
    );

    const today = todayIn('Europe/Berlin');
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      token: renewFormToken(env.FORM_TOKEN_SECRET, req.params.key, req.query.token, tokenLimits),
      locale,
      company: form.tenantName,
      locations: branches,
      fields: form.fields,
      texts: form.texts,
      accentColor: form.accentColor,
      design: form.design,
      timeWindows: TIME_WINDOWS,
      privacyPolicyUrl: form.privacyPolicyUrl,
      dateRange: { min: today, max: addDays(today, MAX_PREFERRED_DATE_DAYS) },
      consents: Object.fromEntries(
        CONSENT_KINDS.map((kind) => [
          kind,
          { id: consents[kind].id, text: renderConsent(consents[kind].body, form.tenantName) },
        ]),
      ),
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

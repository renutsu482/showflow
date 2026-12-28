/**
 * Form page inside the iframe. The URL is /widget/f/<key>?origin=<page>&lang=<de|en>;
 * config and submission use paths relative to it.
 */
import './tokens.css';
import './frame.css';

import { WIDGET_MESSAGE, type Attribution } from '@showflow/shared/constants';

import { renderCustom } from './custom';
import { applyDesign } from './design';
import { el } from './dom';
import { renderForm } from './form';
import { MESSAGES } from './i18n';
import { renderThanks, type SentRequest } from './thanks';
import type { FormConfig, Locale, SubmitResult } from './types';

const params = new URLSearchParams(location.search);
const parentOrigin = params.get('origin') ?? '';
const locale: Locale = params.get('lang') === 'en' ? 'en' : 'de';
const t = MESSAGES[locale];
const basePath = location.pathname.replace(/\/+$/, '');
const root = document.getElementById('app')!;
const embedded = window.parent !== window;
/** The form editor shows its unsaved form here; nothing is loaded or sent. */
const isPreview = basePath.endsWith('/widget/preview/form');
const isPopup = params.get('mode') === 'popup';

/** The way out of a popup, unless the business's own code has one. */
const closeButton = el('button', { type: 'button', class: 'popup-close', 'aria-label': t.close });
closeButton.textContent = '×';
const close = () => post({ type: WIDGET_MESSAGE.close });
if (isPopup) {
  document.body.classList.add('popup');
  document.body.append(closeButton);
  closeButton.addEventListener('click', close);
  // The browser closes the popup only while the focus is outside this frame.
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
  });
}

let attribution: Attribution = {};
let paramValues: Record<string, string> = {};
let isOpen = false;
let maxWidth: number | null | undefined;
let custom: ReturnType<typeof renderCustom> | null = null;

function post(message: Record<string, unknown>): void {
  if (embedded && parentOrigin) window.parent.postMessage(message, parentOrigin);
}

window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window.parent || event.origin !== parentOrigin) return;
  const data = event.data as {
    type?: string;
    attribution?: Attribution;
    config?: FormConfig;
    sent?: SentRequest;
    values?: Record<string, string>;
  } | null;
  if (data?.type === WIDGET_MESSAGE.attribution && data.attribution) {
    attribution = data.attribution;
  }
  if (data?.type === WIDGET_MESSAGE.values && data.values) paramValues = data.values;
  if (data?.type === WIDGET_MESSAGE.opened) {
    isOpen = true;
    custom?.opened();
  }
  if (isPreview && data?.type === WIDGET_MESSAGE.preview && data.config) {
    if (data.sent) showThanks(data.config, data.sent);
    else show(data.config);
  }
});

function postSize(): void {
  // The body's own height: the document's scroll height never drops below the
  // frame's current height, so the frame could not shrink after the form is gone.
  const { height } = document.body.getBoundingClientRect();
  post({ type: WIDGET_MESSAGE.resize, height, maxWidth });
}
new ResizeObserver(postSize).observe(document.body);

function message(text: string, role: 'status' | 'alert' = 'status'): void {
  root.classList.remove('custom');
  closeButton.hidden = false;
  root.replaceChildren(el('p', { class: 'notice', role, text }));
}

async function loadConfig(oldToken?: string): Promise<FormConfig> {
  const query = new URLSearchParams({ origin: parentOrigin, lang: locale });
  if (oldToken) query.set('token', oldToken);
  const res = await fetch(`${basePath}/config?${query}`, { credentials: 'omit' });
  if (!res.ok) throw Object.assign(new Error('config failed'), { status: res.status });
  return (await res.json()) as FormConfig;
}

async function submit(body: unknown): Promise<SubmitResult> {
  const res = await fetch(`${basePath}/leads`, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (res.ok) return { ok: true };
  const payload = (await res.json().catch(() => null)) as {
    error?: { code?: string; details?: Array<{ path: string }> };
  } | null;
  return {
    ok: false,
    status: res.status,
    code: payload?.error?.code,
    fields: Array.isArray(payload?.error?.details) ? payload.error.details : undefined,
  };
}

async function start(): Promise<void> {
  message(t.loading);
  let config: FormConfig;
  try {
    config = await loadConfig();
  } catch (err) {
    message((err as { status?: number }).status === 403 ? t.notAllowed : t.unavailable, 'alert');
    return;
  }
  show(config);
}

/** The thank-you page alone, for the tab of the form editor that changes it. */
function showThanks(config: FormConfig, sent: SentRequest): void {
  maxWidth = config.design.width;
  applyDesign(config.design, config.accentColor);
  renderThanks(root, config, t, sent);
  postSize();
}

function show(config: FormConfig, typed?: FormData): void {
  const isCustom = config.code !== undefined;
  custom?.stop();
  custom = null;
  // The code decides how wide it is.
  maxWidth = isCustom ? null : config.design.width;
  if (isPopup) root.style.maxWidth = isCustom ? '' : `${config.design.width}px`;
  postSize();
  // Opened directly, any page could be shown at Showflow's address, such as a false login.
  if (isCustom && !embedded) {
    message(t.notAllowed, 'alert');
    return;
  }
  if (config.locations.length === 0) {
    message(t.noLocations, 'alert');
    return;
  }
  root.classList.toggle('custom', isCustom);
  closeButton.hidden = false;
  // An old loader does not answer; the request then has the default values.
  const names = config.fields.flatMap((f) => f.param ?? []);
  if (names.length > 0) post({ type: WIDGET_MESSAGE.params, names });
  const deps = {
    config,
    t,
    parentOrigin,
    attribution: () => attribution,
    params: () => paramValues,
    submit: isPreview ? async () => ({ ok: true as const }) : submit,
    refreshToken: async (old: string) => (await loadConfig(old)).token,
    onSubmitted: () =>
      post({ type: WIDGET_MESSAGE.submitted, redirectUrl: config.thanks.redirectUrl }),
  };
  if (isCustom) {
    const hasOwnClose = /showflow\s*\.\s*close\b/.test(config.code!);
    custom = renderCustom(root, {
      ...deps,
      src: `${basePath.replace(/\/preview\/form$/, '/preview')}/custom?lang=${locale}`,
      mode: isPopup ? 'popup' : 'page',
      onClose: close,
      onState: (state) => (closeButton.hidden = state === 'loaded' && hasOwnClose),
    });
    if (isOpen) custom.opened();
    return;
  }
  renderForm(root, {
    ...deps,
    typed,
    reload: async (typed) => {
      // The old token stays: a new one would make a quick second attempt look like a bot.
      show({ ...(await loadConfig()), token: config.token }, typed);
    },
  });
}

post({ type: WIDGET_MESSAGE.ready });
if (isPreview) message(t.loading);
else void start();

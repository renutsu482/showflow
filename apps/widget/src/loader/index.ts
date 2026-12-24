/**
 * Loader script for customer websites:
 *
 *   <script src="https://<api>/widget.js" data-form="<key>" async></script>
 *
 * Mounts the request form in an iframe next to the script tag (or into
 * data-target), passes the page's attribution to it and resizes it.
 * Nothing is stored in the visitor's browser unless the website calls
 * ShowflowWidget.grantConsent().
 */
import {
  DEFAULT_DESIGN,
  FORM_WIDTH,
  isHttpsUrl,
  WIDGET_MESSAGE,
  type Attribution,
} from '@showflow/shared/constants';

import { firstTouch, forgetFirstTouch, readAttribution, readParams } from './attribution';
import { goTo } from './navigate';

export interface MountOptions {
  /** Public key of the form. */
  form: string;
  /** Element or CSS selector to mount into; default: after the script tag. */
  target?: string | Element | null;
  /** "de" or "en"; default: the page language. */
  lang?: string;
}

interface Mounted {
  frame: HTMLIFrameElement;
  origin: string;
}

const script = document.currentScript as HTMLScriptElement | null;
const baseUrl = new URL('.', script?.src ?? location.href);
const mounted: Mounted[] = [];
let consent = false;

const pageLanguage = () =>
  (document.documentElement.lang || navigator.language || 'de').toLowerCase().startsWith('en')
    ? 'en'
    : 'de';

function attribution(): Attribution {
  const current = readAttribution(location.href, document.referrer);
  return consent ? firstTouch(localStorage, current) : current;
}

function sendAttribution(entry: Mounted): void {
  entry.frame.contentWindow?.postMessage(
    { type: WIDGET_MESSAGE.attribution, attribution: attribution() },
    entry.origin,
  );
}

function resolveTarget(target: MountOptions['target']): Element | null {
  if (!target) return null;
  return typeof target === 'string' ? document.querySelector(target) : target;
}

export function mount(options: MountOptions): HTMLIFrameElement {
  const lang = options.lang === 'en' || options.lang === 'de' ? options.lang : pageLanguage();
  const url = new URL(`widget/f/${encodeURIComponent(options.form)}`, baseUrl);
  url.searchParams.set('origin', location.origin);
  url.searchParams.set('lang', lang);

  const frame = document.createElement('iframe');
  frame.src = url.toString();
  frame.title = lang === 'en' ? 'Appointment request' : 'Terminanfrage';
  frame.setAttribute('scrolling', 'no');
  frame.style.cssText = 'display:block;width:100%;height:720px;border:0;';
  frame.style.maxWidth = `${DEFAULT_DESIGN.width}px`;

  const target = resolveTarget(options.target);
  if (target) target.appendChild(frame);
  else if (script?.parentNode && script.parentNode !== document.head) {
    script.parentNode.insertBefore(frame, script.nextSibling);
  } else document.body.appendChild(frame);

  mounted.push({ frame, origin: url.origin });
  return frame;
}

/** The frame does not scroll, so this has to fit 40 fields with 30 options each on a phone. */
const MAX_HEIGHT = 60_000;

window.addEventListener('message', (event: MessageEvent) => {
  const entry = mounted.find((m) => m.frame.contentWindow === event.source);
  if (!entry || event.origin !== entry.origin) return;
  const data = event.data as {
    type?: string;
    height?: unknown;
    maxWidth?: unknown;
    redirectUrl?: unknown;
    names?: unknown;
  } | null;
  switch (data?.type) {
    case WIDGET_MESSAGE.ready:
      sendAttribution(entry);
      break;
    case WIDGET_MESSAGE.params:
      entry.frame.contentWindow?.postMessage(
        { type: WIDGET_MESSAGE.values, values: readParams(location.href, data.names) },
        entry.origin,
      );
      break;
    case WIDGET_MESSAGE.resize:
      if (typeof data.height === 'number' && data.height > 0) {
        entry.frame.style.height = `${Math.min(Math.ceil(data.height), MAX_HEIGHT)}px`;
      }
      if (
        typeof data.maxWidth === 'number' &&
        data.maxWidth >= FORM_WIDTH.min &&
        data.maxWidth <= FORM_WIDTH.max
      ) {
        entry.frame.style.maxWidth = `${data.maxWidth}px`;
      }
      break;
    case WIDGET_MESSAGE.submitted:
      // For the website's own analytics; carries no personal data.
      window.dispatchEvent(new CustomEvent('showflow:submitted'));
      if (typeof data.redirectUrl === 'string' && isHttpsUrl(data.redirectUrl)) {
        goTo(data.redirectUrl);
        break;
      }
      // The form is replaced by a short thank-you note: bring it back into view.
      if (entry.frame.getBoundingClientRect().top < 0) {
        entry.frame.scrollIntoView({ block: 'start' });
      }
      break;
  }
});

/** Call once the visitor consented (e.g. from the website's consent banner). */
function grantConsent(): void {
  consent = true;
  mounted.forEach(sendAttribution);
}

/** Withdraws consent and deletes the stored first touch. */
function revokeConsent(): void {
  consent = false;
  forgetFirstTouch(localStorage);
  mounted.forEach(sendAttribution);
}

declare global {
  interface Window {
    ShowflowWidget?: {
      mount: typeof mount;
      grantConsent: typeof grantConsent;
      revokeConsent: typeof revokeConsent;
    };
  }
}

window.ShowflowWidget = { mount, grantConsent, revokeConsent };

const formKey = script?.dataset.form;
if (formKey) {
  const options: MountOptions = { form: formKey, target: script?.dataset.target ?? null };
  if (script?.dataset.lang) options.lang = script.dataset.lang;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => mount(options));
  } else mount(options);
}

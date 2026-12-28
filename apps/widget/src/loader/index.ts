/**
 * Loader script for customer websites:
 *
 *   <script src="https://<api>/widget.js" data-form="<key>" async></script>
 *
 * Mounts the request form in an iframe next to the script tag (or into
 * data-target), passes the page's attribution to it and resizes it. Without data-form nothing
 * is shown until an element with data-showflow-open="<key>" is clicked; that opens a popup.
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
  /** Of a popup. */
  dialog?: HTMLDialogElement;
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

const languageOf = ({ lang }: MountOptions) =>
  lang === 'en' || lang === 'de' ? lang : pageLanguage();

function createFrame(options: MountOptions, dialog?: HTMLDialogElement): HTMLIFrameElement {
  const lang = languageOf(options);
  const url = new URL(`widget/f/${encodeURIComponent(options.form)}`, baseUrl);
  url.searchParams.set('origin', location.origin);
  url.searchParams.set('lang', lang);
  if (dialog) url.searchParams.set('mode', 'popup');

  const frame = document.createElement('iframe');
  frame.src = url.toString();
  frame.title = lang === 'en' ? 'Appointment request' : 'Terminanfrage';
  if (dialog) {
    // Another color scheme than the frame's own would give it an opaque background.
    frame.style.cssText = 'display:block;width:100%;height:100%;border:0;color-scheme:light;';
  } else {
    frame.setAttribute('scrolling', 'no');
    frame.style.cssText = 'display:block;width:100%;height:720px;border:0;';
    frame.style.maxWidth = `${DEFAULT_DESIGN.width}px`;
  }
  mounted.push({ frame, origin: url.origin, dialog });
  return frame;
}

export function mount(options: MountOptions): HTMLIFrameElement {
  const frame = createFrame(options);

  const target = resolveTarget(options.target);
  if (target) target.appendChild(frame);
  else if (script?.parentNode && script.parentNode !== document.head) {
    script.parentNode.insertBefore(frame, script.nextSibling);
  } else document.body.appendChild(frame);
  return frame;
}

const popups = new Map<string, Mounted>();

function createPopup(form: string): Mounted {
  const dialog = document.createElement('dialog');
  // The website's own styles for dialogs must not get in.
  dialog.style.cssText =
    'position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;' +
    'padding:0;border:0;overflow:hidden;background:transparent;';
  dialog.className = 'showflow-popup';
  if ('adoptedStyleSheets' in document) {
    // Unlike a style element this works with a strict Content Security Policy.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('.showflow-popup::backdrop{background:transparent}');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }
  const options: MountOptions = { form };
  if (script?.dataset.lang) options.lang = script.dataset.lang;
  const frame = createFrame(options, dialog);
  dialog.setAttribute('aria-label', frame.title);
  // The form page has its own way out, but it may never load: the form is switched off, say.
  // Until it has loaded the focus stays here, where Escape works.
  const wayOut = document.createElement('button');
  wayOut.type = 'button';
  wayOut.textContent = '×';
  wayOut.setAttribute('aria-label', languageOf(options) === 'en' ? 'Close' : 'Schließen');
  wayOut.style.cssText =
    'position:fixed;top:12px;right:12px;width:40px;height:40px;margin:0;padding:0;' +
    'border:1px solid #6b7280;border-radius:50%;background:#fff;color:#111;' +
    'font:22px/1 system-ui,sans-serif;cursor:pointer;';
  wayOut.addEventListener('click', () => dialog.close());
  dialog.append(wayOut, frame);
  document.body.append(dialog);
  return mounted.find((m) => m.frame === frame)!;
}

function sendOpened(entry: Mounted): void {
  entry.frame.contentWindow?.postMessage({ type: WIDGET_MESSAGE.opened }, entry.origin);
}

/** Shows a form over the page. It is created once, so what was typed survives closing it. */
export function open(form: string): void {
  const popup = popups.get(form) ?? createPopup(form);
  popups.set(form, popup);
  const dialog = popup.dialog!;
  if (dialog.open) return;
  const page = document.documentElement;
  const { overflow } = page.style;
  page.style.overflow = 'hidden';
  dialog.addEventListener('close', () => (page.style.overflow = overflow), { once: true });
  // Brings along what a popup needs: the page behind is out of reach, Escape closes, and the
  // focus goes back afterwards.
  dialog.showModal();
  // Without the form page the first button gets the focus; the page is told when it is ready.
  const wayOut = dialog.querySelector('button');
  if (wayOut) wayOut.focus();
  else {
    popup.frame.focus();
    sendOpened(popup);
  }
}

document.addEventListener('click', (event) => {
  // With the script twice in the page only one of them may answer.
  if (window.ShowflowWidget !== api || !(event.target instanceof Element)) return;
  const form = event.target.closest('[data-showflow-open]')?.getAttribute('data-showflow-open');
  if (!form) return;
  event.preventDefault();
  open(form);
});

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
      entry.dialog?.querySelector('button')?.remove();
      if (entry.dialog?.open) {
        entry.frame.focus();
        sendOpened(entry);
      }
      break;
    case WIDGET_MESSAGE.close:
      entry.dialog?.close();
      break;
    case WIDGET_MESSAGE.params:
      entry.frame.contentWindow?.postMessage(
        { type: WIDGET_MESSAGE.values, values: readParams(location.href, data.names) },
        entry.origin,
      );
      break;
    case WIDGET_MESSAGE.resize:
      if (entry.dialog) break;
      if (typeof data.height === 'number' && data.height > 0) {
        entry.frame.style.height = `${Math.min(Math.ceil(data.height), MAX_HEIGHT)}px`;
      }
      if (data.maxWidth === null) entry.frame.style.maxWidth = 'none';
      else if (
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
      open: typeof open;
      grantConsent: typeof grantConsent;
      revokeConsent: typeof revokeConsent;
    };
  }
}

const api = { mount, open, grantConsent, revokeConsent };
window.ShowflowWidget = api;

const formKey = script?.dataset.form;
if (formKey) {
  const options: MountOptions = { form: formKey, target: script?.dataset.target ?? null };
  if (script?.dataset.lang) options.lang = script.dataset.lang;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => mount(options));
  } else mount(options);
}

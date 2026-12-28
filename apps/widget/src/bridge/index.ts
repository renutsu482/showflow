/**
 * First script of the page that runs a custom form's code. The page has an opaque origin (see
 * customCsp in the API), so everything goes through messages to the form page around it.
 */
import { CUSTOM_MESSAGE } from '@showflow/shared/constants';

import { createBridge } from './api';
import type { CustomData, Showflow } from './types';

declare global {
  interface Window {
    showflow?: Showflow;
  }
}

/** The form page is served by the same API as this script. */
const parentOrigin = new URL((document.currentScript as HTMLScriptElement).src).origin;
const post = (message: Record<string, unknown>) => window.parent.postMessage(message, parentOrigin);
const isFromParent = (event: MessageEvent) =>
  event.source === window.parent && event.origin === parentOrigin;

function run(code: string, data: CustomData): void {
  // Removes the listeners too, so everything below has to come after it.
  document.open();
  const { api, receive, fillConsents } = createBridge(
    data,
    post,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  window.showflow = api;

  const failed = () => post({ type: CUSTOM_MESSAGE.failed });
  window.addEventListener('error', failed);
  window.addEventListener('unhandledrejection', failed);
  window.addEventListener('message', (event) => {
    if (isFromParent(event)) receive(event.data);
  });
  window.addEventListener('load', () => post({ type: CUSTOM_MESSAGE.loaded }));
  if (data.mode === 'popup') {
    // The browser closes the popup only while the focus is outside this frame.
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') api.close();
      },
      true,
    );
  }
  new MutationObserver(fillConsents).observe(document, { childList: true, subtree: true });

  // Without a doctype the page would always be as high as the frame, which follows the page.
  const hasDoctype = /^(\s|<!--[\s\S]*?-->)*<!doctype/i.test(code);
  document.write(hasDoctype ? code : `<!doctype html>${code}`);
  document.close();

  const page = document.documentElement;
  const postSize = () =>
    post({ type: CUSTOM_MESSAGE.size, height: page.getBoundingClientRect().height });
  new ResizeObserver(postSize).observe(page);
}

window.addEventListener('message', (event) => {
  const message = event.data as { type?: string; code?: string; data?: CustomData } | null;
  if (!isFromParent(event) || message?.type !== CUSTOM_MESSAGE.code) return;
  if (message.code !== undefined && message.data) run(message.code, message.data);
});
// Not earlier: a page that is still being read cannot be opened again.
window.addEventListener('load', () => post({ type: CUSTOM_MESSAGE.hello }));

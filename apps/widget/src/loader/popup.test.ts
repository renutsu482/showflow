import { WIDGET_MESSAGE } from '@showflow/shared/constants';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import './index';

const frames = () => [...document.querySelectorAll('iframe')];
const dialog = () => document.querySelector('dialog')!;
const receive = (data: object, origin = location.origin) =>
  window.dispatchEvent(
    new MessageEvent('message', { data, origin, source: frames()[0]!.contentWindow }),
  );

describe('popup', () => {
  beforeEach(() => {
    // jsdom has the element, but not its methods.
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
  });

  it('loads nothing before the first click, then one frame that stays', async () => {
    document.body.innerHTML =
      '<a href="#elsewhere" data-showflow-open="key-1"><span>Termin</span></a>';
    const page = document.documentElement;
    page.style.overflow = 'clip';
    expect(frames()).toHaveLength(0);

    const click = () => {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true });
      document.querySelector('span')!.dispatchEvent(event);
      return event;
    };
    expect(click().defaultPrevented).toBe(true);
    expect(frames()).toHaveLength(1);
    const url = new URL(frames()[0]!.src);
    expect(url.pathname).toBe('/widget/f/key-1');
    expect(url.searchParams.get('mode')).toBe('popup');
    expect(dialog().open).toBe(true);
    expect(page.style.overflow).toBe('hidden');

    // The frame hears that it is on screen: once it is ready, and every later time.
    const post = vi.spyOn(frames()[0]!.contentWindow!, 'postMessage').mockReturnValue(undefined);
    const opened = () =>
      post.mock.calls.filter(([m]) => (m as { type: string }).type === WIDGET_MESSAGE.opened);
    // While it loads the browser leaves the keyboard with a popup that was closed before.
    const button = document.querySelector('a')!;
    button.focus();
    receive({ type: WIDGET_MESSAGE.ready });
    expect(document.activeElement).toBe(frames()[0]);
    expect(opened()).toHaveLength(1);

    receive({ type: WIDGET_MESSAGE.close }, 'https://evil.example');
    expect(dialog().open).toBe(true);
    // It fills the window; only forms in the page follow their content.
    receive({ type: WIDGET_MESSAGE.resize, height: 500, maxWidth: 480 });
    expect(frames()[0]!.style.height).toBe('100%');

    receive({ type: WIDGET_MESSAGE.close });
    expect(dialog().open).toBe(false);
    await vi.waitFor(() => expect(page.style.overflow).toBe('clip'));

    window.ShowflowWidget!.open('key-1');
    expect(frames()).toHaveLength(1);
    expect(dialog().open).toBe(true);
    expect(opened()).toHaveLength(2);
    // Opening an open one is not an error.
    window.ShowflowWidget!.open('key-1');
  });
});

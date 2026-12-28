import { WIDGET_MESSAGE } from '@showflow/shared/constants';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { mount } from './index';
import { goTo } from './navigate';

vi.mock('./navigate', () => ({ goTo: vi.fn() }));

let frame: HTMLIFrameElement;
const receive = (data: object, origin = location.origin) =>
  window.dispatchEvent(new MessageEvent('message', { data, origin, source: frame.contentWindow }));

describe('widget loader', () => {
  beforeEach(() => {
    document.body.replaceChildren();
    frame = mount({ form: 'key-1', lang: 'de' });
  });

  it('gives the frame the width of the design, within its limits', () => {
    const resize = (maxWidth?: unknown) => {
      receive({ type: WIDGET_MESSAGE.resize, height: 500, maxWidth });
      return frame.style.maxWidth;
    };
    expect(resize()).toBe('640px');
    expect(resize(480)).toBe('480px');
    expect(resize(5000)).toBe('480px');
    expect(resize('100vw')).toBe('480px');
    // A custom form decides itself how wide it is.
    expect(resize(null)).toBe('none');
  });

  it('shows very long forms in full', () => {
    receive({ type: WIDGET_MESSAGE.resize, height: 24_000.4 });
    expect(frame.style.height).toBe('24001px');
  });

  it('tells the website first, then goes to the address of the form', () => {
    vi.mocked(goTo).mockClear();
    const order: string[] = [];
    vi.mocked(goTo).mockImplementation((url) => void order.push(url));
    const onSubmitted = () => void order.push('event');
    window.addEventListener('showflow:submitted', onSubmitted);
    receive({
      type: WIDGET_MESSAGE.submitted,
      redirectUrl: 'https://www.kuechenstudio-weber.example/danke',
    });
    window.removeEventListener('showflow:submitted', onSubmitted);
    expect(order).toEqual(['event', 'https://www.kuechenstudio-weber.example/danke']);
  });

  it('stays on the page without a safe address', () => {
    vi.mocked(goTo).mockClear();
    for (const redirectUrl of [undefined, '', 'javascript:alert(1)', 'http://weber.example', 7]) {
      receive({ type: WIDGET_MESSAGE.submitted, redirectUrl });
    }
    expect(goTo).not.toHaveBeenCalled();
  });

  it('sends the values of hidden fields to the form only', () => {
    history.replaceState(null, '', '/?campaign_id=42&email=a%40b.de');
    const post = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => undefined);
    const names = ['campaign_id'];
    receive({ type: WIDGET_MESSAGE.params, names }, 'https://evil.example');
    expect(post).not.toHaveBeenCalled();
    receive({ type: WIDGET_MESSAGE.params, names });
    expect(post).toHaveBeenCalledWith(
      { type: WIDGET_MESSAGE.values, values: { campaign_id: '42' } },
      location.origin,
    );
    history.replaceState(null, '', '/');
  });

  it('ignores messages of other origins', () => {
    receive({ type: WIDGET_MESSAGE.resize, height: 500, maxWidth: 800 }, 'https://evil.example');
    expect(frame.style.maxWidth).toBe('640px');
  });
});

import { WIDGET_MESSAGE } from '@showflow/shared/constants';
import { beforeEach, describe, expect, it } from 'vitest';

import { mount } from './index';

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
  });

  it('ignores messages of other origins', () => {
    receive({ type: WIDGET_MESSAGE.resize, height: 500, maxWidth: 800 }, 'https://evil.example');
    expect(frame.style.maxWidth).toBe('640px');
  });
});

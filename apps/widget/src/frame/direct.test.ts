import { expect, it, vi } from 'vitest';

import { MESSAGES } from './i18n';

// Otherwise a business could show any page at Showflow's own address, such as a false login.
it('runs own code only inside another page', async () => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
    },
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ code: '<p>', locations: [{ id: 'l-hh' }], fields: [] })),
  );
  document.body.innerHTML = '<main id="app"></main>';
  history.replaceState(null, '', '/widget/f/key-1?origin=https%3A%2F%2Fwww.example&lang=de');
  await import('./index');
  await vi.waitFor(() =>
    expect(document.querySelector('[role=alert]')?.textContent).toBe(MESSAGES.de.notAllowed),
  );
  expect(document.querySelector('iframe')).toBeNull();
});

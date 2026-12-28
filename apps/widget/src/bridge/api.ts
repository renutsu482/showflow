import { branchDate, branchTime, wishTimes } from '@showflow/shared/branch';
import { CUSTOM_MESSAGE, type ConsentKind } from '@showflow/shared/constants';

import { el } from '../frame/dom';
import type { CustomData, FormInfo, Showflow, ShowflowResult } from './types';

const KINDS: ConsentKind[] = ['privacy', 'marketing', 'sms'];

export const hasDoctype = (code: string) =>
  /^(?:\s|<!--(?:(?!-->)[\s\S])*-->)*<!doctype/i.test(code);

/** What a clock in the zone shows, as if it was UTC. */
const wallClock = (at: number, timeZone: string) =>
  Date.parse(
    `${new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'medium' })
      .format(at)
      .replace(' ', 'T')}Z`,
  );

/** The moment at which clocks in the zone show this time. */
function momentOf(wall: number, timeZone: string): number {
  const guess = wall - (wallClock(wall, timeZone) - wall);
  // The guess can lie on the other side of a change to summer time.
  return wall - (wallClock(guess, timeZone) - guess);
}

/** `window.showflow` for the code of a custom form, and what the page around it needs. */
export function createBridge(
  data: CustomData,
  post: (message: Record<string, unknown>) => void,
  visitorZone: string,
) {
  const { wishes, consents, privacyPolicyUrl, privacyLink, ...info } = data;
  const openCallbacks: Array<() => void> = [];
  let running: Promise<ShowflowResult> | null = null;
  let finish: (result: ShowflowResult) => void = () => {};

  const branchOf = (id: string) => {
    const branch = info.branches.find((b) => b.id === id);
    if (!branch) throw new Error(`showflow: unknown branch "${id}"`);
    return branch;
  };

  // One box per kind for the whole visit: code that draws its steps again keeps the ticks.
  const boxes = KINDS.map((kind) => {
    const input = el('input', { type: 'checkbox' });
    const text = el('span', { text: consents[kind] });
    if (kind === 'privacy') {
      text.append(
        ' ',
        el('a', {
          href: privacyPolicyUrl,
          target: '_blank',
          rel: 'noopener noreferrer',
          text: privacyLink,
        }),
      );
    }
    return { kind, input, label: el('label', { class: 'showflow-consent' }, input, text) };
  });

  /** Puts the boxes into the places the code has for them. */
  function fillConsents(): void {
    for (const place of document.querySelectorAll('[data-showflow-consents]')) {
      const kinds = place.getAttribute('data-showflow-consents')!.split(/\s+/).filter(Boolean);
      for (const { kind, label } of boxes) {
        const wanted = kinds.length === 0 || kind === 'privacy' || kinds.includes(kind);
        if (wanted && !label.isConnected) place.append(label);
      }
    }
  }

  const api: Showflow = {
    ready: Promise.resolve<FormInfo>(info),
    times: (branchId, day) => {
      const { id, timeZone } = branchOf(branchId);
      const { min, max } = info.days[id]!;
      // A popup can stay open for days.
      const today = new Date(wallClock(Date.now(), timeZone)).toISOString().slice(0, 10);
      return day > today && day >= min && day <= max ? wishTimes(wishes[id]!, day) : [];
    },
    formatDate: (branchId, day, options) => {
      const { country } = branchOf(branchId);
      if (!options) return branchDate(day, country);
      return new Intl.DateTimeFormat(`${info.language}-${country}`, {
        ...options,
        timeZone: 'UTC',
      }).format(new Date(`${day}T00:00:00Z`));
    },
    formatTime: (branchId, time) => branchTime(time, branchOf(branchId).country),
    visitorTime: (branchId, day, time) => {
      const wall = Date.parse(`${day}T${time}:00Z`);
      const own = wallClock(momentOf(wall, branchOf(branchId).timeZone), visitorZone);
      if (own === wall) return null;
      const otherDay = new Date(own).toISOString().slice(0, 10) !== day;
      return new Intl.DateTimeFormat(navigator.language, {
        timeZone: 'UTC',
        hour: 'numeric',
        minute: '2-digit',
        ...(otherDay && { weekday: 'short' }),
      })
        .format(own)
        .replace(',', '');
    },
    submit: (request) => {
      if (running) return running;
      // Only plain data can be sent; what is none is dropped here instead of failing.
      const plain: unknown = JSON.parse(JSON.stringify(request ?? null));
      const shown = boxes.filter(({ input }) => input.isConnected);
      running = new Promise((resolve) => (finish = resolve));
      post({
        type: CUSTOM_MESSAGE.submit,
        request: plain,
        consents: Object.fromEntries(shown.map(({ kind, input }) => [kind, input.checked])),
      });
      return running;
    },
    close: () => post({ type: CUSTOM_MESSAGE.close }),
    onOpen: (callback) => void openCallbacks.push(callback),
  };

  /** A message of the form page. */
  function receive(message: { type?: string; result?: ShowflowResult } | null): void {
    if (message?.type === CUSTOM_MESSAGE.result && message.result) {
      running = null;
      finish(message.result);
    }
    if (message?.type === CUSTOM_MESSAGE.opened) openCallbacks.forEach((callback) => callback());
  }

  return { api, receive, fillConsents };
}

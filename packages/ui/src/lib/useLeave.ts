import { useLayoutEffect, type RefObject } from 'react';

/** Longest leaving animation in the style sheets; the element is gone after it. */
const LEAVE_MS = 200;

/**
 * Lets an overlay animate out. React removes the element at once, so callers need no "closing"
 * state; the removed element is put back for a moment, inert and marked with `data-leaving`,
 * for its styles to animate. Only for elements that are fixed to the screen.
 */
export function useLeave(open: boolean, ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const node = ref.current;
    if (!open || !node) return;
    // Put back into the page, an element starts scrolled to the top.
    const scrolled = new Map<Element, number>();
    const onScroll = ({ target }: Event) => {
      if (target instanceof Element) scrolled.set(target, target.scrollTop);
    };
    node.addEventListener('scroll', onScroll, true);

    return () => {
      node.removeEventListener('scroll', onScroll, true);
      queueMicrotask(() => {
        // Still in the page: only the effect ran again. Without animations there is nothing to show.
        if (node.isConnected || !node.getAnimations) return;
        // Put back, a frame would load its page again.
        if (node.querySelector('iframe')) return;
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        node.inert = true;
        node.dataset.leaving = '';
        document.body.append(node);
        for (const [element, top] of scrolled) element.scrollTop = top;
        setTimeout(() => node.remove(), LEAVE_MS);
      });
    };
  }, [open, ref]);
}

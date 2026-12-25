import { Component, createRef, type ReactNode } from 'react';

import type { LeadBoard } from '../../../api/types';

interface Props {
  board: LeadBoard;
  className: string | undefined;
  children: ReactNode;
}

/**
 * Cards glide to their new place when the board changes. A class, because only
 * getSnapshotBeforeUpdate sees where they were.
 */
export class Glide extends Component<Props> {
  private root = createRef<HTMLDivElement>();

  private cards = () =>
    Array.from(this.root.current?.querySelectorAll<HTMLElement>('[data-lead]') ?? []);

  override getSnapshotBeforeUpdate(previous: Props): Map<string, DOMRect> | null {
    if (previous.board === this.props.board) return null;
    return new Map(this.cards().map((c) => [c.dataset.lead!, c.getBoundingClientRect()]));
  }

  override componentDidUpdate(_props: Props, _state: unknown, before: Map<string, DOMRect> | null) {
    if (!before || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const card of this.cards()) {
      const from = before.get(card.dataset.lead!);
      // A card with its own offset is being dragged; it stays with the pointer.
      if (!from || card.style.transform) continue;
      const to = card.getBoundingClientRect();
      const [x, y] = [from.left - to.left, from.top - to.top];
      if (!x && !y) continue;
      card.animate?.([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], {
        duration: 380,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
      });
    }
  }

  override render() {
    return (
      <div ref={this.root} className={this.props.className}>
        {this.props.children}
      </div>
    );
  }
}

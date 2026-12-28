import type { Draft } from './draft';

const MAX_STEPS = 50;
/** Changes of the same setting within this time are one step: a typed word, a moved slider. */
const JOIN_MS = 1000;

/** What a change replaced. Not whole drafts: undo must not take back what others saved. */
interface Step {
  key: string | null;
  at: number;
  before: Partial<Draft>;
  after: Partial<Draft>;
}

export interface Editing {
  draft: Draft;
  past: Step[];
  future: Step[];
}

export const startEditing = (draft: Draft): Editing => ({ draft, past: [], future: [] });

/** Applies a change. Steps with the same key are joined; null always starts a new one. */
export function record(
  { draft, past }: Editing,
  after: Partial<Draft>,
  key: string | null,
  at = Date.now(),
): Editing {
  const last = past.at(-1);
  const joins = last && key !== null && last.key === key && at - last.at < JOIN_MS;
  const before = Object.fromEntries(
    Object.keys(after).map((name) => [name, draft[name as keyof Draft]]),
  );
  const step: Step = joins
    ? { key, at, before: { ...before, ...last.before }, after: { ...last.after, ...after } }
    : { key, at, before, after };
  return {
    draft: { ...draft, ...after },
    past: [...(joins ? past.slice(0, -1) : past), step].slice(-MAX_STEPS),
    future: [],
  };
}

export function undo(editing: Editing): Editing {
  const { draft, past, future } = editing;
  const step = past.at(-1);
  if (!step) return editing;
  return {
    draft: { ...draft, ...step.before },
    past: past.slice(0, -1),
    future: [...future, step],
  };
}

export function redo(editing: Editing): Editing {
  const { draft, past, future } = editing;
  const step = future.at(-1);
  if (!step) return editing;
  return {
    draft: { ...draft, ...step.after },
    // Without a key, so that the next change does not join a repeated one.
    past: [...past, { ...step, key: null }],
    future: future.slice(0, -1),
  };
}

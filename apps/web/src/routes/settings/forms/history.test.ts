import {
  DEFAULT_ACCENT,
  DEFAULT_DESIGN,
  DEFAULT_MAIL,
  DEFAULT_THANKS,
  EMPTY_FORM_TEXTS,
} from '@showflow/shared';
import { describe, expect, it } from 'vitest';

import type { Draft } from './draft';
import { record, redo, startEditing, undo } from './history';

const DRAFT: Draft = {
  name: 'Website',
  active: true,
  origins: '',
  privacyPolicyUrl: '',
  fields: [],
  texts: EMPTY_FORM_TEXTS,
  accentColor: DEFAULT_ACCENT,
  design: DEFAULT_DESIGN,
  thanks: DEFAULT_THANKS,
  mail: DEFAULT_MAIL,
  recipients: null,
  code: null,
};

describe('editor history', () => {
  it('takes a word that is typed in one go as one step', () => {
    let editing = startEditing(DRAFT);
    editing = record(editing, { name: 'W' }, 'name', 0);
    editing = record(editing, { name: 'We' }, 'name', 400);
    editing = record(editing, { name: 'Web' }, 'name', 5000);
    editing = undo(editing);
    expect(editing.draft.name).toBe('We');
    editing = undo(editing);
    expect(editing.draft.name).toBe('Website');
    expect(undo(editing)).toBe(editing);
    editing = redo(redo(editing));
    expect(editing.draft.name).toBe('Web');
    expect(redo(editing)).toBe(editing);
  });

  it('does not join steps without a key, and a new change ends redo', () => {
    let editing = startEditing(DRAFT);
    editing = record(editing, { active: false }, null, 0);
    editing = record(editing, { active: true }, null, 1);
    expect(editing.past).toHaveLength(2);
    editing = record(undo(editing), { name: 'Neu' }, 'name', 2);
    expect(editing.future).toEqual([]);
  });

  it('touches only what the step changed', () => {
    const editing = record(startEditing(DRAFT), { name: 'Neu' }, 'name', 0);
    // Meanwhile a save brought in what someone else changed.
    const rebased = { ...editing, draft: { ...editing.draft, origins: 'neu.example' } };
    expect(undo(rebased).draft).toMatchObject({ name: 'Website', origins: 'neu.example' });
  });

  it('remembers 50 steps', () => {
    let editing = startEditing(DRAFT);
    for (let i = 0; i < 60; i++) editing = record(editing, { name: `${i}` }, null, i);
    expect(editing.past).toHaveLength(50);
  });
});

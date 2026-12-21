import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Menu } from './Menu';

function setup() {
  const onGerman = vi.fn();
  const onEnglish = vi.fn();
  render(
    <Menu
      label="Sprache"
      trigger={(props) => (
        <button type="button" {...props}>
          Sprache wählen
        </button>
      )}
      items={[
        { id: 'de', label: 'Deutsch', checked: true, onSelect: onGerman },
        { id: 'en', label: 'English', checked: false, onSelect: onEnglish },
      ]}
    />,
  );
  return { onGerman, onEnglish, trigger: screen.getByRole('button', { name: 'Sprache wählen' }) };
}

describe('Menu', () => {
  it('opens with the keyboard, moves with arrows and selects with Enter', async () => {
    const user = userEvent.setup();
    const { trigger, onEnglish } = setup();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    trigger.focus();
    await user.keyboard('{ArrowDown}');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menu', { name: 'Sprache' })).toBeInTheDocument();
    expect(screen.getByRole('menuitemradio', { name: 'Deutsch' })).toHaveFocus();
    expect(screen.getByRole('menuitemradio', { name: 'Deutsch' })).toBeChecked();

    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitemradio', { name: 'English' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitemradio', { name: 'Deutsch' })).toHaveFocus();

    await user.keyboard('{ArrowUp}{Enter}');
    expect(onEnglish).toHaveBeenCalledOnce();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('closes on Escape and on an outside click', async () => {
    const user = userEvent.setup();
    const { trigger } = setup();
    await user.click(trigger);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    await user.click(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });
});

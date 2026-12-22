import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { InfoTip } from './InfoTip';

describe('InfoTip', () => {
  it('describes its button and pins on click until Escape', async () => {
    const user = userEvent.setup();
    render(<InfoTip label="Hinweis: Abschlussquote">Gezählt nach Eingangsdatum.</InfoTip>);

    const button = screen.getByRole('button', { name: 'Hinweis: Abschlussquote' });
    expect(button).toHaveAccessibleDescription('Gezählt nach Eingangsdatum.');
    expect(button).toHaveAttribute('aria-expanded', 'false');

    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });
});

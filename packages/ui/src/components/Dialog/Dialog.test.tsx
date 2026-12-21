import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Dialog } from './Dialog';

describe('Dialog', () => {
  it('renders an alert dialog with its description and closes on Escape', async () => {
    const onClose = vi.fn();
    render(
      <Dialog
        open
        onClose={onClose}
        role="alertdialog"
        title="Standort löschen?"
        description="Das kann nicht rückgängig gemacht werden."
        footer={<button type="button">Löschen</button>}
      />,
    );
    const dialog = screen.getByRole('alertdialog', { name: 'Standort löschen?' });
    expect(dialog).toHaveAccessibleDescription('Das kann nicht rückgängig gemacht werden.');
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('renders nothing when closed', () => {
    render(<Dialog open={false} onClose={() => {}} title="Hidden" />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

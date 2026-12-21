import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { TBody, THead, Table, Td, Th, Tr } from './Table';

describe('Table', () => {
  it('opens a record by click and by keyboard', async () => {
    const user = userEvent.setup();
    const onActivate = vi.fn();
    render(
      <Table label="Standorte">
        <THead>
          <Tr>
            <Th>Name</Th>
          </Tr>
        </THead>
        <TBody>
          <Tr onActivate={onActivate}>
            <Td>Hamburg</Td>
          </Tr>
        </TBody>
      </Table>,
    );
    expect(screen.getByRole('table', { name: 'Standorte' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Name' })).toBeInTheDocument();

    const row = screen.getByRole('row', { name: 'Hamburg' });
    await user.click(row);
    row.focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onActivate).toHaveBeenCalledTimes(3);
  });
});

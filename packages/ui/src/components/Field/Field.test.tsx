import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Input } from '../Input/Input';
import { Field } from './Field';

describe('Field', () => {
  it('links the label, hint and error to the control', () => {
    render(
      <Field label="E-Mail" hint="Geschäftliche Adresse" error="Ungültige E-Mail" required>
        <Input type="email" />
      </Field>,
    );
    const input = screen.getByLabelText(/E-Mail/);
    expect(input).toBeRequired();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Geschäftliche Adresse Ungültige E-Mail');
  });

  it('keeps an id given to the control', () => {
    render(
      <Field label="Name">
        <Input id="custom-name" />
      </Field>,
    );
    expect(screen.getByLabelText('Name')).toHaveAttribute('id', 'custom-name');
  });
});

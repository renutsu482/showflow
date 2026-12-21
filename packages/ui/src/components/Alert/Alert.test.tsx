import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Alert } from './Alert';

describe('Alert', () => {
  it('announces errors immediately and other messages politely', () => {
    render(
      <>
        <Alert tone="error">Fehler</Alert>
        <Alert tone="success">Gespeichert</Alert>
      </>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Fehler');
    expect(screen.getByRole('status')).toHaveTextContent('Gespeichert');
  });
});

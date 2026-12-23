import { DEFAULT_ACCENT } from '@showflow/shared/constants';

/** Mixes a #rrggbb color with black (0) or white (255). */
function mix(hex: string, share: number, other: 0 | 255): string {
  const parts = [1, 3, 5].map((i) =>
    Math.round(Number.parseInt(hex.slice(i, i + 2), 16) * share + other * (1 - share)),
  );
  return `rgb(${parts.join(', ')})`;
}

/** Sets the form's own color; the standard color comes from the design tokens. */
export function applyAccent(color: string): void {
  if (color.toLowerCase() === DEFAULT_ACCENT.toLowerCase()) return;
  const { style } = document.documentElement;
  style.setProperty('--color-accent', color);
  style.setProperty('--color-accent-hover', mix(color, 0.85, 0));
  style.setProperty('--color-accent-tint', mix(color, 0.12, 255));
}

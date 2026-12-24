import {
  contrast,
  DEFAULT_ACCENT,
  DEFAULT_DESIGN,
  MIN_CONTRAST,
  type FormDesign,
} from '@showflow/shared/constants';

const FIELD_HEIGHT = { small: 36, medium: 40, large: 48 };
const GAP = { tight: 12, normal: 16, wide: 24 };
/** Installed fonts only: loading one from elsewhere would pass on the visitor's IP address. */
const FONTS = {
  sans: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  rounded: "ui-rounded, 'Trebuchet MS', system-ui, sans-serif",
};
const BUTTON = { left: 'flex-start', center: 'center', full: 'stretch' };

const DARK_RED = '#8f2424';
const LIGHT_RED = '#ffb4b4';

/** Mixes a share of one #rrggbb color with another. */
function mix(hex: string, share: number, other: string): string {
  const part = (color: string, i: number) => Number.parseInt(color.slice(i, i + 2), 16);
  return `#${[1, 3, 5]
    .map((i) => Math.round(part(hex, i) * share + part(other, i) * (1 - share)))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;
}

/** The first color that can be read on the background. The design's text color always can. */
const readable = (background: string, text: string, ...colors: string[]) =>
  colors.find((color) => contrast(color, background) >= MIN_CONTRAST) ?? text;

/** Sets the look of the form; the standard look comes from the style sheet. */
export function applyDesign(design: FormDesign, accent: string): void {
  const { style, dataset } = document.documentElement;
  style.cssText = '';
  dataset.labels = design.labels;

  const { background, text, fieldBackground, fontSize, radius } = design;
  const own = (Object.keys(DEFAULT_DESIGN) as Array<keyof FormDesign>).some(
    (key) => String(design[key]).toLowerCase() !== String(DEFAULT_DESIGN[key]).toLowerCase(),
  );
  const ownAccent = accent.toLowerCase() !== DEFAULT_ACCENT.toLowerCase();

  const tint = mix(accent, 0.12, background);

  const variables: Record<string, string> = {
    ...((own || ownAccent) && {
      '--color-accent': accent,
      '--color-accent-hover': mix(accent, 0.85, '#000000'),
      '--color-accent-tint': tint,
      // Black or white can always be read, whatever the tint does to the text color.
      '--color-chosen': readable(tint, '#000000', accent, text, '#ffffff'),
      '--color-link': readable(background, text, accent),
    }),
    ...(own && {
      '--color-bg-surface': background,
      '--color-text': text,
      '--color-text-secondary': readable(background, text, mix(text, 0.75, background)),
      '--color-border': design.fieldBorder,
      '--color-error': readable(background, text, DARK_RED, LIGHT_RED),
      '--color-placeholder': readable(fieldBackground, text, mix(text, 0.75, fieldBackground)),
      '--field-background': fieldBackground,
      '--field-scheme':
        contrast(fieldBackground, '#ffffff') > contrast(fieldBackground, '#000000')
          ? 'dark'
          : 'light',
      '--field-height': `${FIELD_HEIGHT[design.fieldSize]}px`,
      // Below 16px iOS zooms into the field.
      '--field-font-size': `${Math.max(16, fontSize)}px`,
      '--form-gap': `${GAP[design.spacing]}px`,
      '--form-border': design.border ? '1px' : '0px',
      '--radius-control': `${radius}px`,
      '--radius-panel': `${Math.min(radius * 2, 32)}px`,
      '--button-align': BUTTON[design.button],
      '--font-family': FONTS[design.font],
      '--font-size-sm': `${Math.max(12, fontSize - 2)}px`,
      '--font-size-base': `${fontSize - 1}px`,
      '--font-size-md': `${fontSize}px`,
      '--font-size-lg': `${fontSize + 2}px`,
      '--font-size-xl': `${fontSize + 6}px`,
    }),
  };
  for (const [name, value] of Object.entries(variables)) style.setProperty(name, value);
}

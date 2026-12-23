import { DEFAULT_ACCENT, DEFAULT_DESIGN, type FormDesign } from '@showflow/shared';

export interface Theme {
  id: 'standard' | 'airy' | 'warm' | 'elegant' | 'dark';
  accentColor: string;
  design: FormDesign;
}

const theme = (id: Theme['id'], accentColor: string, look: Partial<FormDesign> = {}): Theme => ({
  id,
  accentColor,
  design: { ...DEFAULT_DESIGN, ...look },
});

/** Starting points for a form's look; every setting can be changed afterwards. */
export const THEMES: Theme[] = [
  theme('standard', DEFAULT_ACCENT),
  theme('airy', '#0B4F7C', {
    fieldSize: 'large',
    spacing: 'wide',
    radius: 12,
    fontSize: 15,
    button: 'full',
    border: false,
    text: '#1F2D3A',
    fieldBackground: '#F4F7FA',
    fieldBorder: '#D5DEE6',
  }),
  theme('warm', '#9A3F1D', {
    radius: 8,
    font: 'rounded',
    background: '#FBF5EC',
    text: '#4A3428',
    fieldBorder: '#E3D3BF',
  }),
  theme('elegant', '#333333', {
    spacing: 'wide',
    radius: 0,
    font: 'serif',
    fontSize: 15,
    button: 'center',
    text: '#2B2B2B',
    fieldBorder: '#B8B8B8',
  }),
  theme('dark', '#2A7A5F', {
    radius: 6,
    background: '#1C2321',
    text: '#F2F5F3',
    fieldBackground: '#28312E',
    fieldBorder: '#56635E',
  }),
];

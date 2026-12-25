import type { App } from 'vue';
import PrimeVue from 'primevue/config';
import { definePreset } from '@primevue/themes';
import Aura from '@primevue/themes/aura';
import Tooltip from 'primevue/tooltip';

/**
 * Preset der SVWS-Apps (ADR 0009): PrimeVue **Aura** mit Primärfarbe Emerald.
 * Die Farben der App stehen als eigene CSS-Variablen in `styles/theme.css`; dort werden auch
 * `--p-primary-color` und `--p-primary-hover-color` fest auf die Emerald-Werte gesetzt.
 *
 * SVWS-Backup ist ein Desktop-Werkzeug: kleinere Eckenradien und kompaktere Formularfelder.
 */
const SvwsAuraDesktop = definePreset(Aura, {
  semantic: {
    borderRadius: { none: '0', xs: '2px', sm: '3px', md: '4px', lg: '5px', xl: '7px' },
    formField: { borderRadius: '4px', paddingX: '0.6rem', paddingY: '0.35rem' },
    focusRing: { width: '1px', style: 'solid', offset: '2px' },
    colorScheme: {
      // Emerald-600/700 hell, Emerald-400/300 dunkel (Aura nähme sonst -500 bzw. -400).
      light: {
        primary: { color: '{primary.600}', hoverColor: '{primary.700}', activeColor: '{primary.800}' },
      },
      dark: {
        primary: { color: '{primary.400}', hoverColor: '{primary.300}', activeColor: '{primary.200}' },
        // Dunkle Flächen Emerald-getönt: 900 = `--surface`, 700 = `--app-border`, 950 nahe `--bg-a`.
        surface: {
          0: '#ffffff',
          50: '#f2f5f4',
          100: '#e5ebe9',
          200: '#cbd6d3',
          300: '#a6b8b3',
          400: '#7d968f',
          500: '#58756d',
          600: '#3d5a52',
          700: '#2a4040',
          800: '#1f3a33',
          900: '#142b25',
          950: '#091c19',
        },
      },
    },
  },
});

/** Registriert PrimeVue inkl. Theme (klassenbasierter Dunkelmodus über `.dark` an `<html>`). */
export function installPrimeVue(app: App): void {
  app.use(PrimeVue, {
    theme: { preset: SvwsAuraDesktop, options: { darkModeSelector: '.dark' } },
  });
  app.directive('tooltip', Tooltip);
}

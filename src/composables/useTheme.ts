import { computed, ref, watchEffect } from 'vue';

export type ThemeMode = 'light' | 'dark' | 'system';

/** Gemeinsamer Schlüssel aller SVWS-Apps (ADR 0009), damit die Wahl app-übergreifend gilt. */
export const THEME_SCHLUESSEL = 'dark-mode';

const REIHENFOLGE: ThemeMode[] = ['light', 'dark', 'system'];

export function leseThemeMode(speicher: Pick<Storage, 'getItem'> = localStorage): ThemeMode {
  try {
    const wert = speicher.getItem(THEME_SCHLUESSEL);
    return wert === 'light' || wert === 'dark' || wert === 'system' ? wert : 'system';
  } catch {
    return 'system';
  }
}

export function naechsterThemeMode(aktuell: ThemeMode): ThemeMode {
  return REIHENFOLGE[(REIHENFOLGE.indexOf(aktuell) + 1) % REIHENFOLGE.length];
}

const mode = ref<ThemeMode>('system');
const systemDunkel = ref(false);
let gestartet = false;

/** Dunkelmodus: Klasse `dark` an `<html>`, Wahl in `localStorage` (`light` | `dark` | `system`). */
export function useTheme() {
  if (!gestartet) {
    gestartet = true;
    mode.value = leseThemeMode();
    const abfrage = window.matchMedia('(prefers-color-scheme: dark)');
    systemDunkel.value = abfrage.matches;
    abfrage.addEventListener('change', (e) => (systemDunkel.value = e.matches));
  }

  const istDunkel = computed(() => mode.value === 'dark' || (mode.value === 'system' && systemDunkel.value));

  watchEffect(() => {
    document.documentElement.classList.toggle('dark', istDunkel.value);
    try {
      localStorage.setItem(THEME_SCHLUESSEL, mode.value);
    } catch {
      /* Speicher nicht verfügbar: Wahl gilt nur für diese Sitzung. */
    }
  });

  return {
    mode,
    istDunkel,
    wechseln: () => (mode.value = naechsterThemeMode(mode.value)),
  };
}

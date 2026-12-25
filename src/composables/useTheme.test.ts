import { describe, expect, it } from 'vitest';
import { THEME_SCHLUESSEL, leseThemeMode, naechsterThemeMode } from './useTheme';

describe('Theme', () => {
  it('nutzt den gemeinsamen Schlüssel der SVWS-Apps', () => {
    expect(THEME_SCHLUESSEL).toBe('dark-mode');
  });

  it.each([
    ['light', 'light'],
    ['dark', 'dark'],
    ['system', 'system'],
    ['blau', 'system'],
    [null, 'system'],
  ])('liest %s als %s', (gespeichert, erwartet) => {
    expect(leseThemeMode({ getItem: () => gespeichert })).toBe(erwartet);
  });

  it('fällt bei nicht verfügbarem Speicher auf system zurück', () => {
    expect(
      leseThemeMode({
        getItem: () => {
          throw new Error('gesperrt');
        },
      }),
    ).toBe('system');
  });

  it('wechselt hell → dunkel → system → hell', () => {
    expect(naechsterThemeMode('light')).toBe('dark');
    expect(naechsterThemeMode('dark')).toBe('system');
    expect(naechsterThemeMode('system')).toBe('light');
  });
});

import { describe, expect, it } from 'vitest';
import { ladeGemerkteVerbindung, speichereVerbindung, STANDARD_VERBINDUNG } from './sitzung';

function speicher(inhalt: Record<string, string> = {}) {
  return {
    getItem: (k: string) => inhalt[k] ?? null,
    setItem: (k: string, v: string) => void (inhalt[k] = v),
    inhalt,
  };
}

describe('gemerkte Verbindung', () => {
  it('speichert nie das Kennwort', () => {
    const s = speicher();
    speichereVerbindung({ host: 'db', port: 3307, benutzer: 'u', kennwort: 'geheim' }, s);
    const roh = Object.values(s.inhalt).join('');
    expect(roh).not.toContain('geheim');
    expect(roh).not.toContain('zertifikatVertrauen');
    expect(ladeGemerkteVerbindung(s)).toEqual({ host: 'db', port: 3307, benutzer: 'u' });
  });

  it('liefert Standardwerte bei leerem oder kaputtem Speicher', () => {
    expect(ladeGemerkteVerbindung(speicher())).toEqual(STANDARD_VERBINDUNG);
    expect(ladeGemerkteVerbindung(speicher({ 'svws-backup.verbindung': '{kaputt' }))).toEqual(STANDARD_VERBINDUNG);
  });
});

import { describe, expect, it } from 'vitest';
import type { SicherungsDatei } from '@/types/bridge';
import { leseZeitpunkt, sicherungenVon, waehleStand, zeitpunktFeld } from './stand';

function datei(schema: string, zeit: string): SicherungsDatei {
  return { name: `${schema}_${zeit}.sqlite`, pfad: `/b/${schema}/${zeit}.sqlite`, bytes: 1, geaendert: 0, schema, format: 'sqlite', meta: { zeitpunkt: new Date(zeit).toISOString() } as SicherungsDatei['meta'] };
}

const LISTE = [datei('a', '2026-12-20T10:00:00'), datei('a', '2026-12-22T10:00:00'), datei('a', '2026-12-24T10:00:00'), datei('b', '2026-12-23T10:00:00')];

describe('Stand wählen', () => {
  it('nimmt ohne Grenze die neueste Sicherung des Schemas', () => {
    expect(waehleStand(LISTE, 'a', null)?.pfad).toBe('/b/a/2026-12-24T10:00:00.sqlite');
    expect(waehleStand(LISTE, 'b', null)?.schema).toBe('b');
  });
  it('nimmt mit Grenze die letzte Sicherung bis dahin, auch genau zur Grenze', () => {
    expect(waehleStand(LISTE, 'a', new Date('2026-12-23T12:00:00').getTime())?.pfad).toBe('/b/a/2026-12-22T10:00:00.sqlite');
    expect(waehleStand(LISTE, 'a', new Date('2026-12-22T10:00:00').getTime())?.pfad).toBe('/b/a/2026-12-22T10:00:00.sqlite');
  });
  it('liefert null, wenn nichts passt oder das Schema keine Sicherung hat', () => {
    expect(waehleStand(LISTE, 'a', new Date('2026-12-01T00:00:00').getTime())).toBeNull();
    expect(waehleStand(LISTE, 'c', null)).toBeNull();
  });
  it('sortiert die Sicherungen eines Schemas, neueste zuerst', () => {
    expect(sicherungenVon(LISTE, 'a').map((d) => d.name)).toEqual(['a_2026-12-24T10:00:00.sqlite', 'a_2026-12-22T10:00:00.sqlite', 'a_2026-12-20T10:00:00.sqlite']);
  });
});

describe('Zeitpunktfeld', () => {
  it('liest und schreibt Ortszeit', () => {
    const z = leseZeitpunkt('2026-12-25T14:30');
    expect(z).toBe(new Date(2026, 11, 25, 14, 30).getTime());
    expect(zeitpunktFeld(new Date(2026, 0, 5, 9, 7))).toBe('2026-01-05T09:07');
  });
  it('lehnt Ungültiges ab', () => {
    expect(leseZeitpunkt('')).toBeNull();
    expect(leseZeitpunkt('morgen')).toBeNull();
    expect(leseZeitpunkt('2026-13-45T25:00')).toBeNull();
  });
});

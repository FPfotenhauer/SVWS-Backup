import { describe, expect, it } from 'vitest';
import type { SicherungsDatei } from '@/types/bridge';
import { datumFeld, datumVorTagen, leseDatum, planeAufraeumen, ueberblick } from './aufraeumen';

function d(schema: string | null, tag: number, bytes = 10): SicherungsDatei {
  const zeit = new Date(2026, 11, tag, 10).toISOString();
  return { name: `${schema ?? 'x'}_${tag}`, pfad: `/b/${schema ?? 'x'}/${tag}`, bytes, geaendert: Date.parse(zeit), schema, format: 'sqlite', meta: schema ? ({ zeitpunkt: zeit } as SicherungsDatei['meta']) : null };
}
const LISTE = [d('a', 1), d('a', 5), d('a', 10), d('b', 2), d('b', 3), d('c', 4)];
const GRENZE = new Date(2026, 11, 8).getTime();

describe('Aufräumen planen', () => {
  it('löscht, was vor der Grenze liegt, und behält mindestens die neuesten', () => {
    const p = planeAufraeumen(LISTE, GRENZE, 1);
    expect(p.loeschen.map((x) => x.name).sort()).toEqual(['a_1', 'a_5', 'b_2']);
    expect(p.geschuetzt.map((x) => x.name)).toEqual(['b_3', 'c_4']);
    expect(p.bleiben.map((x) => x.name)).toEqual(['a_10']);
    expect(p.bytes).toBe(30);
  });
  it('mit 0 zu behaltenden wird auch die neueste gelöscht, wenn sie alt genug ist', () => {
    expect(planeAufraeumen(LISTE, GRENZE, 0).loeschen).toHaveLength(5);
  });
  it('mit 2 zu behaltenden bleiben je Schema die zwei neuesten', () => {
    const p = planeAufraeumen(LISTE, GRENZE, 2);
    expect(p.loeschen.map((x) => x.name)).toEqual(['a_1']);
  });
  it('löscht ohne Grenze nichts', () => {
    const p = planeAufraeumen(LISTE, null, 0);
    expect(p.loeschen).toHaveLength(0);
    expect(p.bleiben).toHaveLength(6);
  });
  it('behandelt Dateien ohne Schema je einzeln und nimmt die Dateizeit', () => {
    const p = planeAufraeumen([d(null, 1), d(null, 2)], GRENZE, 1);
    expect(p.geschuetzt).toHaveLength(2);
  });
});

describe('Überblick', () => {
  it('fasst je Schema zusammen', () => {
    const [a, b] = ueberblick(LISTE);
    expect(a).toMatchObject({ schema: 'a', anzahl: 3, bytes: 30 });
    expect(a.aelteste).toBeLessThan(a.neueste);
    expect(b.schema).toBe('b');
  });
});

describe('Datum', () => {
  it('rechnet Tage zurück und liest Datumsfelder', () => {
    const jetzt = new Date(2026, 11, 25, 15, 30);
    expect(datumFeld(datumVorTagen(30, jetzt))).toBe('2026-11-25');
    expect(leseDatum('2026-11-25')).toBe(new Date(2026, 10, 25).getTime());
    expect(leseDatum('2026-02-30')).toBeNull();
    expect(leseDatum('')).toBeNull();
  });
});

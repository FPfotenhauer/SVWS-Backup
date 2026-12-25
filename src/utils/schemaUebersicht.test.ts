import { describe, expect, it } from 'vitest';
import { geloeschteSchemas, kompakteUebersicht, sicherungenVon, type SchemaDetails } from './schemaUebersicht';
import type { SicherungsDatei } from '@/types/bridge';

const datei = (schema: string | null, datenbank?: string | null) =>
  ({ name: 'x', schema, meta: datenbank === undefined ? null : { datenbank } }) as unknown as SicherungsDatei;
const details = (revision: number | null, sicherungen: SicherungsDatei[] | null): SchemaDetails => ({
  eintrag: { name: 'a', tabellen: 10, bytes: 1024, geaendert: null, kollation: null },
  svws: revision === null ? null : { name: 'a', revision, verdorben: false, inKonfiguration: true, deaktiviert: false },
  sicherungen,
});

describe('sicherungenVon', () => {
  it('nimmt nur Sicherungen des Schemas und nicht die eines anderen Datenbankservers', () => {
    const gut = [datei('a'), datei('a', null), datei('a', 'db:3306')];
    expect(sicherungenVon([...gut, datei('b'), datei(null), datei('a', 'anders:3306')], 'a', 'db:3306')).toEqual(gut);
  });
});

describe('kompakteUebersicht', () => {
  it('fasst Revision, Tabellen, Größe und fehlende Sicherungen zusammen', () => {
    expect(kompakteUebersicht([details(46, [datei('a')]), details(48, [])])).toBe('Revision 46–48 · 20 Tabellen · 2,0 KB · 1 ohne Sicherung');
    expect(kompakteUebersicht([details(48, [datei('a')]), details(48, [datei('a')])])).toBe('Revision 48 · 20 Tabellen · 2,0 KB · alle mit Sicherung');
  });

  it('behauptet nichts über Unbekanntes', () => {
    expect(kompakteUebersicht([details(null, null), details(null, null)])).toBe('20 Tabellen · 2,0 KB');
  });
});

describe('geloeschteSchemas', () => {
  const am = (schema: string | null, geaendert: number) => ({ name: `${schema}${geaendert}`, schema, geaendert, meta: null }) as unknown as SicherungsDatei;
  it('findet Schemas, die es nur noch als Sicherung gibt, mit ihrer neuesten Sicherung', () => {
    const r = geloeschteSchemas([am('weg', 1), am('weg', 3), am('weg', 2), am('neuer', 9), am('Da', 5), am(null, 7)], ['da', 'leer']);
    expect(r.map((s) => [s.name, s.anzahl, s.letzte.geaendert])).toEqual([['neuer', 1, 9], ['weg', 3, 3]]);
  });
});

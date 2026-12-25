import { describe, expect, it } from 'vitest';
import { laufStatus, laufTitel, type Lauf } from './laeufe';
import type { SchemaErgebnis } from './sicherung';

const DATEN = { datei: '/z/a.sql', bytes: 1, sha256: 'x', dauerMs: 1 };
const OK = (schema: string): SchemaErgebnis => ({ schema, ok: true, daten: DATEN });
const FEHLER = (schema: string): SchemaErgebnis => ({ schema, ok: false, fehler: 'kaputt' });
const ABGEBROCHEN = (schema: string): SchemaErgebnis => ({ schema, ok: false, abgebrochen: true, fehler: 'Abgebrochen.' });
const sicherung = (...ergebnisse: SchemaErgebnis[]): Lauf => ({ id: 1, zeit: new Date(), art: 'sicherung', format: 'SQL-Dump', ergebnisse });
const restore = (rest: object): Lauf => ({ id: 1, zeit: new Date(), art: 'restore', schema: 'a', quelle: 'a.sql', ...rest });

describe('Status und Titel eines Laufs', () => {
  it.each<[Lauf, string, string]>([
    [sicherung(OK('a')), 'ok', '„a“ gesichert'],
    [sicherung(OK('a'), OK('b')), 'ok', '2 Schemas gesichert'],
    [sicherung(OK('a'), FEHLER('b')), 'warnung', '1 von 2 Schemas gesichert'],
    [sicherung(FEHLER('a'), FEHLER('b')), 'fehler', '0 von 2 Schemas gesichert'],
    [sicherung(ABGEBROCHEN('a')), 'warnung', 'Sicherung von „a“ abgebrochen'],
    [sicherung(FEHLER('a')), 'fehler', 'Sicherung von „a“ fehlgeschlagen'],
    [sicherung({ ...OK('a'), daten: { ...DATEN, warnung: 'ohne Metadaten' } }), 'warnung', '„a“ gesichert'],
    [restore({ daten: { schema: 'a', art: 'neu', bytes: 1, dauerMs: 1, sicherung: null } }), 'ok', '„a“ wiederhergestellt'],
    [restore({ fehler: { fehler: 'x' } }), 'fehler', 'Wiederherstellen von „a“ fehlgeschlagen'],
    [restore({ fehler: { fehler: 'x', abgebrochen: true } }), 'warnung', 'Wiederherstellen von „a“ abgebrochen'],
  ])('%#', (lauf, status, titel) => {
    expect(laufStatus(lauf)).toBe(status);
    expect(laufTitel(lauf)).toBe(titel);
  });
});

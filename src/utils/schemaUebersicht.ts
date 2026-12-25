import type { SchemaEintrag, SicherungsDatei, SvwsSchemaInfo } from '@/types/bridge';
import { zeitpunktVon } from '@/stores/sicherungen';
import { formatBytes } from '@/utils/format';

/** Alles, was über ein ausgewähltes Schema bekannt ist. */
export interface SchemaDetails {
  eintrag: SchemaEintrag;
  /** Angaben des SVWS-Servers; `null`, wenn unbekannt oder kein SVWS-Schema. */
  svws: SvwsSchemaInfo | null;
  /** Sicherungen dieses Schemas, neueste zuerst; `null`, solange der Ordner nicht gelesen ist. */
  sicherungen: SicherungsDatei[] | null;
}

/**
 * Sicherungen eines Schemas dieser Datenbank. Nennen die Metadaten einen anderen Datenbankserver, gehört die Datei zu
 * einem gleichnamigen Schema anderswo und darf hier nicht als Sicherung gelten.
 */
export function sicherungenVon(liste: readonly SicherungsDatei[], schema: string, datenbank: string | null): SicherungsDatei[] {
  return liste.filter((d) => d.schema === schema && (!d.meta?.datenbank || datenbank === null || d.meta.datenbank === datenbank));
}

/** Schema, das es nur noch als Sicherung gibt. */
export interface GeloeschtesSchema {
  name: string;
  /** Neueste Sicherung. */
  letzte: SicherungsDatei;
  anzahl: number;
}

/**
 * Schemas mit Sicherungen, die nicht (mehr) in der Datenbank stehen, zuletzt gesicherte zuerst. `vorhandene` muss alle
 * Schemas enthalten, nicht nur die gerade angezeigten. Die Groß-/Kleinschreibung zählt nicht, wie bei der Namensprüfung.
 */
export function geloeschteSchemas(liste: readonly SicherungsDatei[], vorhandene: readonly string[]): GeloeschtesSchema[] {
  const da = new Set(vorhandene.map((n) => n.toLowerCase()));
  const gefunden = new Map<string, GeloeschtesSchema>();
  for (const datei of liste) {
    if (datei.schema === null || da.has(datei.schema.toLowerCase())) continue;
    const bisher = gefunden.get(datei.schema);
    if (!bisher) gefunden.set(datei.schema, { name: datei.schema, letzte: datei, anzahl: 1 });
    else {
      bisher.anzahl++;
      if (zeitpunktVon(datei) > zeitpunktVon(bisher.letzte)) bisher.letzte = datei;
    }
  }
  return [...gefunden.values()].sort((a, b) => zeitpunktVon(b.letzte) - zeitpunktVon(a.letzte));
}

/** Kurzfassung für mehrere Schemas, z. B. `Revision 46–48 · 904 Tabellen · 286,1 MB · 1 ohne Sicherung`. */
export function kompakteUebersicht(details: readonly SchemaDetails[]): string {
  const summe = (wert: (e: SchemaEintrag) => number) => details.reduce((s, d) => s + wert(d.eintrag), 0);
  const revisionen = details.map((d) => d.svws?.revision).filter((r): r is number => typeof r === 'number');
  const teile: string[] = [];
  if (revisionen.length > 0) {
    const [von, bis] = [Math.min(...revisionen), Math.max(...revisionen)];
    teile.push(von === bis ? `Revision ${von}` : `Revision ${von}–${bis}`);
  }
  teile.push(`${summe((e) => e.tabellen)} Tabellen`, formatBytes(summe((e) => e.bytes)));
  const ohne = details.filter((d) => d.sicherungen?.length === 0).length;
  if (ohne > 0) teile.push(`${ohne} ohne Sicherung`);
  else if (details.every((d) => d.sicherungen !== null)) teile.push('alle mit Sicherung');
  return teile.join(' · ');
}

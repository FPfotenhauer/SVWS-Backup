import type { SicherungsDatei } from '@/types/bridge';

/** Zeitpunkt einer Sicherung: aus den Metadaten, sonst die Änderungszeit der Datei. */
export function zeitVon(datei: SicherungsDatei): number {
  return datei.meta ? Date.parse(datei.meta.zeitpunkt) : datei.geaendert;
}

/** Schlüssel, nach dem Sicherungen einem Schema zugeordnet werden (ohne erkennbares Schema je Datei eigen). */
function schemaVon(datei: SicherungsDatei): string {
  return datei.schema ?? `(${datei.name})`;
}

/** Kennzahlen der Sicherungen eines Schemas. */
export interface SchemaUeberblick {
  schema: string;
  anzahl: number;
  bytes: number;
  aelteste: number;
  neueste: number;
}

/** Fasst Sicherungen je Schema zusammen; sortiert nach Schemaname. */
export function ueberblick(dateien: SicherungsDatei[]): SchemaUeberblick[] {
  const je = new Map<string, SchemaUeberblick>();
  for (const d of dateien) {
    const name = schemaVon(d);
    const z = zeitVon(d);
    const e = je.get(name);
    if (e) {
      e.anzahl++;
      e.bytes += d.bytes;
      e.aelteste = Math.min(e.aelteste, z);
      e.neueste = Math.max(e.neueste, z);
    } else je.set(name, { schema: name, anzahl: 1, bytes: d.bytes, aelteste: z, neueste: z });
  }
  return [...je.values()].sort((a, b) => a.schema.localeCompare(b.schema));
}

/** Ergebnis des Aufräumens: was gelöscht würde, was bleibt, und was nur wegen der Mindestzahl bleibt. */
export interface Aufraeumplan {
  loeschen: SicherungsDatei[];
  bleiben: SicherungsDatei[];
  /** Älter als die Grenze, aber durch „mindestens n behalten“ geschützt. */
  geschuetzt: SicherungsDatei[];
  bytes: number;
}

/**
 * Plant das Aufräumen: Gelöscht werden Sicherungen, die vor `grenze` (Millisekunden) entstanden sind, außer den
 * `behalten` neuesten je Schema. Ohne `grenze` wird nichts gelöscht.
 */
export function planeAufraeumen(dateien: SicherungsDatei[], grenze: number | null, behalten: number): Aufraeumplan {
  const plan: Aufraeumplan = { loeschen: [], bleiben: [], geschuetzt: [], bytes: 0 };
  const je = new Map<string, SicherungsDatei[]>();
  for (const d of dateien) je.set(schemaVon(d), [...(je.get(schemaVon(d)) ?? []), d]);
  for (const liste of je.values()) {
    liste.sort((a, b) => zeitVon(b) - zeitVon(a));
    liste.forEach((d, i) => {
      const alt = grenze !== null && zeitVon(d) < grenze;
      if (!alt) plan.bleiben.push(d);
      else if (i < Math.max(0, behalten)) plan.geschuetzt.push(d);
      else {
        plan.loeschen.push(d);
        plan.bytes += d.bytes;
      }
    });
  }
  return plan;
}

/** Zählt Sicherungen je Schema (für die Bestätigung). */
export function zaehleJeSchema(dateien: SicherungsDatei[]): { schema: string; anzahl: number; bytes: number }[] {
  return ueberblick(dateien).map(({ schema, anzahl, bytes }) => ({ schema, anzahl, bytes }));
}

/** Datum (Ortszeit, 00:00 Uhr) vor `tage` Tagen. */
export function datumVorTagen(tage: number, jetzt = new Date()): Date {
  const d = new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate());
  d.setDate(d.getDate() - tage);
  return d;
}

/** `JJJJ-MM-TT` in Ortszeit für ein Datumsfeld. */
export function datumFeld(d: Date): string {
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

/** Liest den Wert eines Datumsfelds als Beginn dieses Tages in Ortszeit; `null`, wenn ungültig. */
export function leseDatum(wert: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(wert);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d.getTime() : null;
}

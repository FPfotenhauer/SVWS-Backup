import type { SicherungsDatei } from '@/types/bridge';

/** Zeitpunkt einer Sicherung: aus den Metadaten, sonst die Änderungszeit der Datei. */
function zeitVon(datei: SicherungsDatei): number {
  return datei.meta ? Date.parse(datei.meta.zeitpunkt) : datei.geaendert;
}

/** Sicherungen eines Schemas, die neuesten zuerst. */
export function sicherungenVon(dateien: SicherungsDatei[], schema: string): SicherungsDatei[] {
  return dateien.filter((d) => d.schema === schema).toSorted((a, b) => zeitVon(b) - zeitVon(a));
}

/**
 * Wählt den Stand eines Schemas: die neueste Sicherung, die nicht nach `grenze` (Millisekunden) entstanden ist.
 * Ohne `grenze` die neueste überhaupt; `null`, wenn es keine passende gibt.
 */
export function waehleStand(dateien: SicherungsDatei[], schema: string, grenze: number | null): SicherungsDatei | null {
  return sicherungenVon(dateien, schema).find((d) => grenze === null || zeitVon(d) <= grenze) ?? null;
}

/** Liest den Wert eines `datetime-local`-Feldes (Ortszeit, `JJJJ-MM-TTThh:mm`) als Millisekunden; `null`, wenn ungültig. */
export function leseZeitpunkt(wert: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(wert)) return null;
  const zeit = new Date(wert).getTime();
  return Number.isNaN(zeit) ? null : zeit;
}

/** Wert für ein `datetime-local`-Feld in Ortszeit. */
export function zeitpunktFeld(datum: Date): string {
  const z = (n: number) => String(n).padStart(2, '0');
  return `${datum.getFullYear()}-${z(datum.getMonth() + 1)}-${z(datum.getDate())}T${z(datum.getHours())}:${z(datum.getMinutes())}`;
}

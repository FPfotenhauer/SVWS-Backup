import { defineStore } from 'pinia';
import { ref } from 'vue';
import type { RestoreErgebnis } from '@/types/bridge';
import type { RestoreFehler } from '@/stores/restore';
import type { Format, SchemaErgebnis } from '@/stores/sicherung';

/** Abgeschlossener Sicherungslauf über ein oder mehrere Schemas. */
export interface SicherungsLauf {
  id: number;
  zeit: Date;
  art: 'sicherung';
  format: Format;
  ergebnisse: SchemaErgebnis[];
}

/** Abgeschlossenes Wiederherstellen; genau eines von `daten` und `fehler` ist gesetzt. */
export interface RestoreLauf {
  id: number;
  zeit: Date;
  art: 'restore';
  schema: string;
  /** Dateiname der eingespielten Sicherung. */
  quelle: string;
  daten?: RestoreErgebnis;
  fehler?: RestoreFehler;
}

export type Lauf = SicherungsLauf | RestoreLauf;
export type LaufStatus = 'ok' | 'warnung' | 'fehler';

/** `warnung`: abgebrochen, nur teilweise gelungen oder mit Hinweis abgeschlossen. */
export function laufStatus(lauf: Lauf): LaufStatus {
  if (lauf.art === 'restore') return lauf.daten ? 'ok' : lauf.fehler?.abgebrochen ? 'warnung' : 'fehler';
  if (lauf.ergebnisse.every((e) => e.ok)) return lauf.ergebnisse.some((e) => e.daten?.warnung) ? 'warnung' : 'ok';
  return lauf.ergebnisse.some((e) => e.ok) || lauf.ergebnisse.every((e) => e.abgebrochen) ? 'warnung' : 'fehler';
}

/** Kurze Überschrift der Statuskarte. */
export function laufTitel(lauf: Lauf): string {
  if (lauf.art === 'restore') {
    if (lauf.daten) return `„${lauf.schema}“ wiederhergestellt`;
    return lauf.fehler?.abgebrochen ? `Wiederherstellen von „${lauf.schema}“ abgebrochen` : `Wiederherstellen von „${lauf.schema}“ fehlgeschlagen`;
  }
  const { ergebnisse } = lauf;
  const gelungen = ergebnisse.filter((e) => e.ok).length;
  if (ergebnisse.length > 1) {
    return gelungen === ergebnisse.length ? `${gelungen} Schemas gesichert` : `${gelungen} von ${ergebnisse.length} Schemas gesichert`;
  }
  const [einziges] = ergebnisse;
  if (einziges.ok) return `„${einziges.schema}“ gesichert`;
  return einziges.abgebrochen ? `Sicherung von „${einziges.schema}“ abgebrochen` : `Sicherung von „${einziges.schema}“ fehlgeschlagen`;
}

type OhneId<T> = T extends Lauf ? Omit<T, 'id' | 'zeit'> : never;

/** Abgeschlossene Vorgänge der Sitzung, neueste zuerst (ADR 0005, ADR 0010): nur im Speicher, ohne Zugangsdaten. */
export const useLaeufeStore = defineStore('laeufe', () => {
  const liste = ref<Lauf[]>([]);
  let naechsteId = 1;

  /** Nimmt einen abgeschlossenen Vorgang auf und liefert seine Kennung. */
  function hinzufuegen(lauf: OhneId<Lauf>): number {
    const id = naechsteId++;
    liste.value.unshift({ ...lauf, id, zeit: new Date() });
    return id;
  }

  /** Aktualisiert die Fehlerangaben, z. B. nachdem das unvollständige Schema gelöscht wurde. */
  function setzeRestoreFehler(id: number, fehler: RestoreFehler): void {
    const lauf = liste.value.find((l) => l.id === id);
    if (lauf?.art === 'restore') lauf.fehler = fehler;
  }

  function leeren(): void {
    liste.value = [];
  }

  return { liste, hinzufuegen, setzeRestoreFehler, leeren };
});

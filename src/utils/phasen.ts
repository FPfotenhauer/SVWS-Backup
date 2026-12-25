import type { RestoreFortschritt, RestorePhase } from '@/types/bridge';

const PHASEN: Record<RestorePhase, string> = {
  pruefen: 'Sicherung wird geprüft …',
  sicherheitssicherung: 'Sicherheitssicherung des Zielschemas wird angelegt …',
  vorbereiten: 'Zielschema wird vorbereitet …',
  einspielen: 'Daten werden eingespielt …',
  serverImport: 'Der SVWS-Server legt das Schema an und übernimmt die Daten …',
  einrichten: 'Das Schema wird am SVWS-Server eingerichtet …',
};

/** Text zur laufenden Phase beim Einspielen einer Sicherung. */
export function phasenText(f: RestoreFortschritt | null, sqlite: boolean): string {
  if (!f) return PHASEN.pruefen;
  if (f.phase === 'einspielen' && sqlite) return 'Die Datei wird zum SVWS-Server hochgeladen …';
  return PHASEN[f.phase];
}

/** Fortschritt in Prozent; `null`, wenn die Phase keinen messbaren hat. */
export function phasenProzent(f: RestoreFortschritt | null): number | null {
  if (!f || (f.phase !== 'einspielen' && f.phase !== 'sicherheitssicherung') || !f.bytesGesamt) return null;
  return Math.min(100, Math.round(((f.bytesGelesen ?? 0) / f.bytesGesamt) * 100));
}

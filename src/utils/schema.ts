/** Erlaubte Schemanamen; muss zu `SCHEMA_MUSTER` in `electron/verbindung.cjs` passen (dort wird es erzwungen). */
export const SCHEMA_MUSTER = /^[A-Za-z0-9_][A-Za-z0-9_$-]{0,63}$/;

/** Schemas der MariaDB selbst: nie Ziel eines Restores. */
export const SYSTEMSCHEMAS = ['information_schema', 'mysql', 'performance_schema', 'sys'];

/**
 * Prüft den Namen eines NEUEN Zielschemas.
 *
 * @returns eine Fehlermeldung, oder `null`, wenn der Name zulässig ist
 */
export function pruefeNeuenSchemanamen(name: string, vorhandene: readonly string[]): string | null {
  if (name === '') return 'Bitte einen Namen eingeben.';
  if (!SCHEMA_MUSTER.test(name)) {
    return 'Erlaubt sind Buchstaben, Ziffern, _, $ und - (höchstens 64 Zeichen, nicht mit - beginnend).';
  }
  if (SYSTEMSCHEMAS.includes(name.toLowerCase())) return 'Dieser Name ist für die MariaDB reserviert.';
  if (vorhandene.some((v) => v.toLowerCase() === name.toLowerCase())) return 'Ein Schema mit diesem Namen gibt es schon.';
  return null;
}

/** Schlägt einen freien Namen für ein neu angelegtes Zielschema vor: `<schema>_restore_<JJJJMMTT>`. */
export function schlageSchemanamenVor(dateiSchema: string | null, vorhandene: readonly string[], datum: Date): string {
  const z = (n: number) => String(n).padStart(2, '0');
  const stempel = `${datum.getFullYear()}${z(datum.getMonth() + 1)}${z(datum.getDate())}`;
  const suffix = `_restore_${stempel}`;
  const basis = (dateiSchema ?? 'svws').slice(0, 64 - suffix.length - 3);
  let kandidat = `${basis}${suffix}`;
  for (let i = 2; pruefeNeuenSchemanamen(kandidat, vorhandene) !== null && i < 100; i++) kandidat = `${basis}${suffix}-${i}`;
  return kandidat;
}

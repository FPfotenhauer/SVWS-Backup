/** Menschenlesbare Größe (Basis 1024), z. B. `12,3 MB`. */
export function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes) || bytes < 0) return '–';
  const einheiten = ['B', 'KB', 'MB', 'GB', 'TB'];
  let wert = bytes;
  let stufe = 0;
  while (wert >= 1024 && stufe < einheiten.length - 1) {
    wert /= 1024;
    stufe++;
  }
  const text = stufe === 0 ? String(wert) : wert.toFixed(1).replace('.', ',');
  return `${text} ${einheiten[stufe]}`;
}

/** Datum und Uhrzeit auf Deutsch, z. B. `25.12.2026, 09:05`; `–` bei fehlendem Wert. */
export function formatDatumZeit(wert: number | string | null | undefined): string {
  if (wert === null || wert === undefined) return '–';
  const datum = new Date(wert);
  if (Number.isNaN(datum.getTime())) return '–';
  return datum.toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
}

const FORMAT_TEXT: Record<string, string> = { sql: 'SQL', 'sql.gz': 'SQL (gzip)', 'sql.zip': 'SQL (ZIP)', sqlite: 'SQLite', zip: 'SQLite (ZIP)' };

/** Lesbare Bezeichnung des Sicherungsformats. */
export function formatFormat(format: string): string {
  return FORMAT_TEXT[format] ?? format;
}

/** `true` für SQLite-Datenbanken, auch im ZIP-Archiv (Weg über die API des SVWS-Servers). */
export function istSqliteFormat(format: string): boolean {
  return format === 'sqlite' || format === 'zip';
}

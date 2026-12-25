/** Menschenlesbare Größe (Basis 1024), z. B. `12,3 MB`. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '–';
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

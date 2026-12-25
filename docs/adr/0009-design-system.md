# ADR 0009: Design-System der SVWS-Apps

## Status

Accepted

## Kontext

SVWS-Backup gehört zur Familie der SVWS-Werkzeuge (SVWS-Import, SVWS-Prognos, SVWS-Foto u. a.). Für sie gilt ein
gemeinsames Design-System: PrimeVue 4 mit dem Preset Aura und der Primärfarbe **Emerald**, alle Farben als eigene
CSS-Variablen ([SVWS-Prognos ADR 0017](https://github.com/SVWS-NRW/SVWS-Prognos/blob/master/docs/adr/0017-design-system.md),
umgesetzt u. a. in SVWS-Foto ADR 0017). Das erste Gerüst von SVWS-Backup hatte ein eigenes, schlichtes Aussehen und
folgte dem nicht.

## Entscheidung

SVWS-Backup übernimmt das Design-System der SVWS-Apps:

* **PrimeVue 4**, Preset **Aura**, Primärfarbe Emerald (`#059669` hell, `#34d399` dunkel), als Preset
  `SvwsAuraDesktop` in `src/plugins/primevue.ts`. Kleinere Eckenradien und kompaktere Formularfelder (Desktop-Dichte).
  PrimeVue und Icons (`primeicons`) stehen in `devDependencies`; Vite bündelt sie (wie in ADR 0002 für die
  Oberfläche vorgesehen).
* **Gemeinsame Tokenliste** (`--accent`, `--accent-hover`, `--bg-a`, `--bg-b`, `--surface`, `--app-bg`,
  `--app-accent`, `--app-ink`, `--app-border`) mit den Werten der Prognos-ADR für hell (`:root`) und dunkel
  (`:root.dark`) in `src/styles/theme.css`, dazu `--p-primary-color` und `--p-primary-hover-color` sowie der
  Emerald-Hintergrundverlauf auf `body`. Komponenten verwenden diese Variablen, keine `--p-*`-Farben.
* **Dunkelmodus** über die Klasse `dark` an `<html>`. Die Wahl `light | dark | system` steht im `localStorage`
  unter dem gemeinsamen Schlüssel **`dark-mode`** (`src/composables/useTheme.ts`), damit sie app-übergreifend gilt.
  Ein Skript (`public/theme-init.js`) setzt die Klasse vor dem ersten Anstrich; es liegt in einer eigenen Datei, weil
  die Content-Security-Policy kein Inline-Skript erlaubt.
* **Fachliche Farben** tragen das Präfix `--backup-` und sind unabhängig vom Akzent: `--backup-ok` (Sicherung
  erfolgreich), `--backup-warning` (z. B. unverschlüsselte Verbindung), `--backup-danger` (Fehler),
  `--backup-muted` (Hinweise).
* Native Pfeile in Zahlenfeldern sind ausgeblendet; UI-Text ist nicht markierbar, Eingaben sowie Ergebnisse
  (Dateipfad, Prüfsumme; Klasse `auswaehlbar`) schon.
* Das App-Symbol (`build/icon.svg`, `build/icon.png`) ist Emerald ([ADR 0007](0007-auslieferung.md)).
* Oberflächentexte sind deutsch.

## Begründung

* Einheitliches Erscheinungsbild der SVWS-Werkzeuge; die Theme-Wahl wird zwischen ihnen geteilt.
* Eigene CSS-Variablen machen die Farben unabhängig von PrimeVue-Interna (siehe die Erkenntnisse in der
  Prognos-ADR, etwa dass `--p-surface-ground` in PrimeVue 4 nicht existiert).
* Ein Wechsel des Akzents oder eine Aktualisierung des Aura-Presets berührt die App-Farben nicht.

## Alternativen

* Eigenes schlichtes CSS (erstes Gerüst) → weicht von den übrigen Werkzeugen ab
* Anderer Akzent (wie SVWS-Foto ADR 0016, Blau) → SVWS-Backup hat keine fachliche Grün-Semantik, die dagegen spräche

## Konsequenzen

* Neue Abhängigkeiten: `primevue`, `@primevue/themes`, `primeicons` (nur Build-Zeit).
* Die Tokenliste muss von Hand mit den übrigen SVWS-Apps abgeglichen werden.
* Erfolg wird grün dargestellt und liegt farblich nah am Akzent. Unterschieden wird über Ort und Form
  (Meldung mit Symbol, Verlauf), nicht allein über die Farbe.
* Screenshots in der Dokumentation zeigen das helle Erscheinungsbild.

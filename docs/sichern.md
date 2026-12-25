---
title: Sichern
layout: page
---

# Sichern

Wählen Sie links ein oder mehrere Schemas aus. Jedes Schema wird einzeln gesichert.
Unter den Aktionen sehen Sie im Bereich **Status** den Fortschritt und danach das Ergebnis, bei mehreren Schemas
zusammengefasst (z. B. „3 von 4 Schemas gesichert“). Ein **Klick auf die Meldung** zeigt je Schema Datei, Größe,
Dauer und Prüfsumme oder den Fehler. Die Meldungen bleiben bis zum Abmelden stehen.
Laufende Sicherungen lassen sich abbrechen.

## SQL-Dump (MariaDB)

Erzeugt eine vollständige SQL-Datei mit Tabellen, Daten, Sichten, Triggern, Prozeduren, Funktionen und Events.

- **Komprimieren (gzip)** ist standardmäßig an. Das spart Platz (`.sql.gz`). Ohne Haken entsteht eine lesbare `.sql`.
- Das Programm prüft am Ende, dass der Dump **vollständig** ist. Nur dann gilt die Sicherung als erfolgreich.
  Eine unvollständige Datei bleibt nicht im Sicherungsordner liegen.
- Der Dump ist in sich konsistent, auch wenn der Server währenddessen läuft.

> **Hinweis:** Prozeduren und Funktionen werden nur gesichert, wenn der Benutzer das
> Recht `EXECUTE` hat. Ohne dieses Recht fehlen sie unbemerkt. Ein Administrator hat es.

## SQLite-Backup (SVWS-Server)

Lädt eine SQLite-Sicherung vom SVWS-Server herunter. Das Programm braucht dafür die
**Adresse des SVWS-Servers** in den [Einstellungen](einstellungen.md). Angemeldet wird dabei mit Ihrem MariaDB-Benutzer.

- **Als ZIP-Archiv speichern** ist standardmäßig an und erzeugt statt `.sqlite` eine `.zip`. Ohne Haken entsteht die reine `.sqlite`. Beide Formen lassen sich wieder einspielen.
- Die **Revision** der Datenbank wird mit abgelegt.

## Wo liegen die Sicherungen?

```
<Sicherungsordner>/
└── <Schemaname>/
    ├── <Schemaname>_2026-12-24_031500.sql.gz
    ├── <Schemaname>_2026-12-24_031500.sql.gz.meta.json
    ├── <Schemaname>_2026-12-25_031500.sqlite
    └── <Schemaname>_2026-12-25_031500.sqlite.meta.json
```

Der Dateiname enthält Schema, Datum und Uhrzeit (lokale Zeit). Bestehende Dateien werden nie überschrieben.

Zu jeder Sicherung gehört eine kleine **Metadaten-Datei** (`….meta.json`) mit
Zeitpunkt, Schema, Format, Revision, Benutzername, Datenbankserver, Größe und **SHA-256-Prüfsumme**.
Kennwörter stehen dort nicht. Kopieren oder verschieben Sie Sicherungen immer **zusammen mit** ihrer `.meta.json`.

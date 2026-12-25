---
title: Sicherungen verwalten
layout: page
---

# Sicherungen verwalten

**Sicherungen verwalten …** (Bereich *Sicherungen*) zeigt alle Sicherungen im Sicherungsordner.

| Spalte | Inhalt |
|---|---|
| Schema | Name des gesicherten Schemas |
| Zeitpunkt | Wann die Sicherung erstellt wurde |
| Revision | Datenbank-Revision zum Zeitpunkt der Sicherung (falls bekannt) |
| Benutzer | MariaDB-Benutzer, der sie erzeugt hat |
| Format | SQL-Dump, SQL-Dump (gzip), SQLite oder SQLite (ZIP) |
| Größe | Dateigröße |

Mit dem Feld **Schema filtern** grenzen Sie die Liste ein. Pro Sicherung gibt es:

- **Wiederherstellen**: öffnet den [Wiederherstellen-Dialog](wiederherstellen.md) mit dieser Sicherung.
- **Im Ordner anzeigen**: öffnet den Dateimanager an der Datei.
- **Löschen**: entfernt Sicherung samt Metadaten nach einer Rückfrage (**Sicherung löschen?**).
  Das Programm löscht nur Sicherungsdateien innerhalb des Sicherungsordners.

## Sicherungen aus älteren Versionen

Dateien, die direkt im Sicherungsordner liegen (ohne Schema-Unterordner), werden weiterhin
angezeigt und lassen sich einspielen. Ihnen fehlen Metadaten wie Revision und Benutzer.

## Aufbewahrung

Das Programm löscht von sich aus **nichts**. Räumen Sie alte Sicherungen bei Bedarf hier oder im Dateimanager auf.

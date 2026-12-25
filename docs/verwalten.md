---
title: Sicherungen verwalten
layout: page
---

# Sicherungen verwalten

**Verwalten …** (Kachel *Sicherungen*) verwandelt den rechten Bereich in die Sicherungsverwaltung. Mit **← Aktionen** oben
kehren Sie zu den Aktionen zurück.

## Welche Sicherungen erscheinen

Die Verwaltung folgt der **Auswahl links**: Sind Schemas angekreuzt, sehen Sie deren Sicherungen, sonst die aller Schemas
(auch von Schemas, die es nicht mehr gibt). Die Auswahl lässt sich bei geöffneter Verwaltung ändern. Oben stehen
**Anzahl und Gesamtgröße** und bei mehreren Schemas eine Übersicht mit Anzahl, Größe, ältester und neuester Sicherung je Schema.

## Aufräumen

Der Kasten **Aufräumen** löscht alte Sicherungen der gewählten Schemas:

1. **Älter als:** ein Datum eintragen oder eine Schnellauswahl wählen (1 Monat, 3 Monate, 6 Monate, 1 Jahr).
   Gemeint sind Sicherungen, die vor 0:00 Uhr dieses Tages entstanden sind.
2. **Je Schema mindestens die neuesten … behalten:** Standard ist 1. So bleibt von jedem Schema immer mindestens der neueste Stand
   erhalten, auch wenn er älter als das Datum ist.
3. **Vorschau:** Der Kasten nennt, wie viele Sicherungen mit welcher Größe gelöscht würden und wie viele bleiben.
   In der Tabelle sind diese Zeilen rot hinterlegt und mit *wird gelöscht* gekennzeichnet; Zeilen mit *bleibt* sind nur wegen der
   Mindestzahl geschützt.
4. **n Sicherungen löschen …** zeigt eine Rückfrage mit der Zahl je Schema. Bleibt danach für ein Schema keine Sicherung übrig, steht
   dort eine Warnung.

Das Aufräumen berücksichtigt **alle** Formate, auch wenn die Tabelle nach einem Format gefiltert ist.

## Einzelne Sicherungen

In der Tabelle lässt sich nach **Zeitpunkt, Schema und Größe** sortieren und nach **Format** filtern. Pro Sicherung gibt es:

- **Wiederherstellen:** öffnet den [Wiederherstellen-Dialog](wiederherstellen.md) mit dieser Sicherung.
- **Im Ordner anzeigen:** öffnet den Dateimanager an der Datei.
- **Löschen:** entfernt Sicherung samt Metadaten nach einer Rückfrage.

Mit den Kästchen links markieren Sie mehrere Zeilen und löschen sie mit **n ausgewählte löschen …** gemeinsam. Beim Löschen läuft ein
Fortschrittsbalken; scheitert einzelnes, nennt das Ergebnis die betroffenen Dateien und die übrigen werden trotzdem gelöscht.
Gelöscht wird nur innerhalb des Sicherungsordners.

| Spalte | Inhalt |
|---|---|
| Zeitpunkt | Wann die Sicherung erstellt wurde; *vor Ersetzen* kennzeichnet Sicherheitssicherungen |
| Schema | Name des gesicherten Schemas (entfällt, wenn nur ein Schema gewählt ist) |
| Rev. | Datenbank-Revision zum Zeitpunkt der Sicherung (falls bekannt) |
| Format | SQL-Dump, SQL-Dump (gzip), SQLite oder SQLite (ZIP) |
| Größe | Dateigröße |

Während eines Sicherns oder Wiederherstellens sind die Lösch- und Wiederherstellen-Knöpfe gesperrt.

## Sicherungen aus älteren Versionen

Dateien, die direkt im Sicherungsordner liegen (ohne Schema-Unterordner), werden weiterhin
angezeigt und lassen sich einspielen. Ihnen fehlen Metadaten wie Revision und Benutzer. Beim Aufräumen zählt jede solche Datei
für sich und ist durch „mindestens … behalten“ geschützt.

## Aufbewahrung

Das Programm löscht von sich aus **nichts**. Räumen Sie alte Sicherungen hier oder im Dateimanager auf.

---
title: Wiederherstellen
layout: page
---

# Wiederherstellen

Wählen Sie rechts **Wiederherstellen …**. Der Dialog führt in drei Schritten durch.

## 1. Sicherung auswählen

Die Tabelle zeigt alle Sicherungen aus dem Sicherungsordner mit **Schema, Zeitpunkt, Revision, Benutzer, Format und Größe**,
die neuesten zuerst. Mit **Andere Datei …** wählen Sie eine Sicherung von woanders, etwa von einem anderen Server.

Das Programm prüft die Datei, bevor etwas verändert wird:

- Dateityp und Lesbarkeit,
- bei SQL-Dumps die **Vollständigkeit** (Abschlusszeile),
- bei Sicherungen mit Metadaten die **Prüfsumme**. Weicht sie ab, wurde die Datei verändert oder beschädigt.
  Das Programm lehnt sie dann ab.

## 2. Ziel

**Neues Schema anlegen** (empfohlen)
: Geben Sie den Namen des neuen Schemas ein. Bestehende Schemas bleiben unberührt.
  Gibt es den Namen schon, wird abgelehnt.

**Vorhandenes Schema ersetzen**
: Wählen Sie das Schema aus. Sein gesamter Inhalt wird **gelöscht und durch die Sicherung ersetzt**.
  Zur Bestätigung müssen Sie den **Namen des Schemas eintippen**.
  Standardmäßig ist **Vorher eine Sicherheitssicherung des aktuellen Stands anlegen** aktiv, lassen Sie das an.
  Geht etwas schief, nennt Ihnen das Programm den Ort dieser Sicherung.

> Ersetzen ist nicht rückgängig zu machen, außer über die Sicherheitssicherung.
> Spielen Sie im Zweifel zuerst in ein neues Schema ein und prüfen Sie das Ergebnis.

### SQL-Dumps und der Schemaname

Normalerweise lässt sich ein Dump unter jedem Namen einspielen. Enthält er aber **Verweise auf den
ursprünglichen Schemanamen** (etwa in Triggern oder Prozeduren), würde das Einspielen unter anderem Namen das
*Quellschema* verändern. Das Programm erkennt das, erlaubt das Zurückspielen dann **nur unter dem
ursprünglichen Namen** und zeigt den Grund an.

## 3. Administrator des Schemas (nur SQLite-Sicherungen)

Beim Einspielen über den SVWS-Server legt dieser den Schema-Administrator neu an. Geben Sie daher
**Benutzername** und **Kennwort** für das Schema an. Der Benutzername darf nicht `root` sein.
Das Kennwort wird nach dem Vorgang aus dem Dialog gelöscht.

> Der SVWS-Server ersetzt ein vorhandenes Schema beim SQLite-Import ohne eigene Rückfrage.
> Die Bestätigung durch Eintippen des Namens und die Sicherheitssicherung übernimmt dieses Programm.

## Ergebnis und Fehler

- Der Dialog zeigt die **Phase** (Prüfen, Sichern, Einspielen, …).
- Bei **Erfolg** schließt er sich, das Ergebnis steht unter den Aktionen im Bereich **Status**. Ein Klick darauf zeigt die Einzelheiten.
- Bei einem **Fehler** bleibt er offen und zeigt die Ursache.
- Ein **neu angelegtes**, aber misslungenes Schema können Sie über **Neu angelegtes Schema löschen** wieder entfernen.
  Das geht nur für Schemas, die in dieser Sitzung angelegt wurden.
- Beim SQLite-Import gilt: Bricht der Vorgang nach vollständigem Upload ab, kann das Schema
  **unvollständig** sein. Das Programm meldet das ausdrücklich. Spielen Sie dann erneut ein oder nutzen Sie die Sicherheitssicherung.

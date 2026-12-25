---
title: Wiederherstellen
layout: page
---

# Wiederherstellen

Wählen Sie rechts **Wiederherstellen …**. Der Dialog führt in drei Schritten durch.

## 1. Sicherung auswählen

Ist genau ein Schema ausgewählt, zeigt die Tabelle zuerst nur dessen Sicherungen aus dem Schemaordner. Sonst zeigt sie alle
Sicherungen aus dem Sicherungsordner. Angezeigt werden **Schema, Zeitpunkt, Revision, Benutzer, Format und Größe**,
die neuesten zuerst. Mit **Andere Datei …** wählen Sie jede andere Sicherung, etwa die eines anderen Schemas oder von einem anderen Server.
Ein ZIP-Archiv darf eine SQLite-Sicherung oder einen SQL-Dump enthalten.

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

## Mehrere Schemas auf einmal

Sind **mehrere Schemas** ausgewählt, heißt der Knopf **n Schemas wiederherstellen …**. Jedes Schema wird dann aus seinem eigenen Ordner
zurückgesichert und **ersetzt** das vorhandene. Der Dialog führt in drei Schritten:

1. **Stand wählen:** *Jeweils die neueste Sicherung* oder *Stand zu einem Zeitpunkt* (Datum und Uhrzeit). Dann gilt je Schema die letzte
   Sicherung bis zu diesem Zeitpunkt, etwa „so, wie es Montag früh war“.
2. **Sicherungen prüfen:** Die Tabelle zeigt je Schema die gewählte Sicherung (Zeitpunkt, Format, Revision) und das Ergebnis der Prüfung.
   Sie können je Schema eine andere Sicherung wählen. Schemas ohne passende oder mit unbrauchbarer Sicherung werden **übersprungen**
   und bleiben unverändert.
3. **Bestätigen:** Tippen Sie die **Anzahl** der Schemas ein, die ersetzt werden. Die Sicherheitssicherung des aktuellen Stands je
   Schema ist angehakt (empfohlen).

Die Schemas werden nacheinander eingespielt. Ein Fehler hält die übrigen nicht auf, ein Abbruch schon. Jedes Schema erscheint als eigene
Meldung unter den Aktionen. SQLite-Sicherungen brauchen hier **kein Kennwort** des Schema-Administrators; der Datenbankbenutzer des
Schemas bleibt unverändert. Ob ein Schema angehoben werden muss, fragt das Programm danach in den Einzelheiten der jeweiligen Meldung.
Der SVWS-Server sollte die Schemas während des Einspielens nicht verwenden.

## Ein gelöschtes Schema wiederherstellen

Steht ein Schema nicht mehr in der Datenbank, gibt es aber noch Sicherungen davon, erscheint es unter
**Gelöschtes Schema …** (Kachel *Wiederherstellen*). Die Zahl am Knopf zeigt, wie viele es sind.

1. Wählen Sie das Schema mit **Wiederherstellen …** aus.
2. Vorgewählt sind die neueste Sicherung und der ursprüngliche Name. Beides können Sie noch ändern.
3. Starten Sie mit **Wiederherstellen**.

Kennt der SVWS-Server das Schema danach nicht mehr, bietet das Programm an, es dort einzurichten (siehe unten).

## Revision des Schemas

Vor dem Start zeigt der Dialog die **Revision der Sicherung** und die des **SVWS-Servers**.

| Sicherung | Was geschieht |
|---|---|
| **SQL-Dump**, älter als der Server | Das Schema kommt in seiner alten Revision zurück. Danach **fragt das Programm**, ob es auf die aktuelle Revision angehoben werden soll. |
| **SQLite**, älter als der Server | Der SVWS-Server hebt das Schema beim Einspielen **immer selbst** an, eine Rückfrage ist nicht möglich. |
| **SQL-Dump**, neuer als der Server | Einspielen ist möglich, der Server kann das Schema aber erst nach einem Update nutzen. |
| **SQLite**, neuer als der Server | Wird nicht eingespielt. Aktualisieren Sie zuerst den SVWS-Server. |

Das Anheben übernimmt der SVWS-Server. Es lässt sich **nicht rückgängig machen** und nicht abbrechen, die Sicherungsdatei
bleibt aber unverändert. Mit **Nicht anheben** bleibt das Schema, wie es ist. Bis zum Abmelden können Sie es über die
Meldung im Bereich **Status** nachholen. Ohne erreichbaren SVWS-Server entfällt die Rückfrage.

## Am SVWS-Server einrichten

Benutzer können sich erst anmelden, wenn das Schema in der Konfiguration des SVWS-Servers steht. Fehlt es dort nach dem
Einspielen eines SQL-Dumps, **fragt das Programm**, ob es eingerichtet werden soll, gegebenenfalls nach der Frage zur Revision.

Geben Sie den **Datenbankbenutzer** an, mit dem der Server auf das Schema zugreifen soll (nicht `root`), und sein **Kennwort**:

- **Den Benutzer gibt es schon:** Geben Sie sein bisheriges Kennwort an. Stimmt es nicht, wird nichts verändert.
- **Den Benutzer gibt es noch nicht:** Er wird mit diesem Kennwort angelegt.

Der Benutzer erhält alle Rechte auf das Schema. Der SVWS-Server speichert Benutzername und Kennwort in seiner
Konfiguration, dieses Programm speichert das Kennwort nicht.

Mit **Nicht einrichten** überspringen Sie den Schritt. Bis zum Abmelden können Sie ihn über die Meldung im Bereich
**Status** nachholen, später im AdminClient. Sie müssen mit MariaDB-Administratorrechten (root) angemeldet sein. Ohne diese
Rechte kann das Programm den Stand nicht feststellen und fragt nicht.

## Ergebnis und Fehler

- Der Dialog zeigt die **Phase** (Prüfen, Sichern, Einspielen, …).
- Bei **Erfolg** schließt er sich, das Ergebnis steht unter den Aktionen im Bereich **Status**. Ein Klick darauf zeigt die Einzelheiten.
- Bei einem **Fehler** bleibt er offen und zeigt die Ursache.
- Ein **neu angelegtes**, aber misslungenes Schema können Sie über **Neu angelegtes Schema löschen** wieder entfernen.
  Das geht nur für Schemas, die in dieser Sitzung angelegt wurden.
- Beim SQLite-Import gilt: Bricht der Vorgang nach vollständigem Upload ab, kann das Schema
  **unvollständig** sein. Das Programm meldet das ausdrücklich. Spielen Sie dann erneut ein oder nutzen Sie die Sicherheitssicherung.

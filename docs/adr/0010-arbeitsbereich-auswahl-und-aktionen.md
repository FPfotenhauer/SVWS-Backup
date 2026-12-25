# ADR 0010: Arbeitsbereich mit Mehrfachauswahl und Aktionsbereich

## Status

Accepted

## Kontext

Eine Schule oder ein Dienstleister betreut oft mehrere SVWS-Schemas auf einer MariaDB. Das erste Gerüst bot je Zeile
eine Schaltfläche „Sichern“ und ließ sich nur Schema für Schema bedienen. Mit Wiederherstellen (ADR 0008) und dem
SQLite-Backup (ADR 0006) kommen weitere Aktionen hinzu, die zu einer Auswahl passen.

## Entscheidung

* **Anmeldung:** Die Anmeldemaske steht **mittig** im Fenster (waagerecht und senkrecht, unter der Kopfleiste).
* **Arbeitsbereich nach der Anmeldung:** zwei Bereiche nebeneinander, in voller Fensterbreite und mit Abstand zum
  Fensterrand (`inhalt--breit`), **nicht** zentriert und nicht in der Breite begrenzt:
  * **links** die Schemaliste, **linksbündig**, jede Zeile mit **Checkbox**, dazu eine Checkbox zum Auswählen aller;
  * **rechts** der **Aktionsbereich** für die ausgewählten Schemas.
* **Metadatenkarte** (`SchemaKarte.vue`) über den Aktionen, nur bei einer Auswahl: für ein Schema Revision, Tabellen, Größe
  und letzte Sicherung, für mehrere eine Zusammenfassung. Ein Klick öffnet die Einzelheiten je Schema (`SchemaDialog.vue`).
  Sicherungen eines gleichnamigen Schemas auf einem anderen Datenbankserver (laut Metadaten) zählen nicht.
* **Aktionsbereich** (`AktionenPanel.vue`):
  * zeigt die Zahl der ausgewählten Schemas oder den Hinweis, links auszuwählen;
  * bietet die verfügbaren Aktionen als gleich aufgebaute Kacheln an: **SQL-Dump** (gzip), **SQLite-Backup** (ZIP),
    **Wiederherstellen** (auch für gelöschte Schemas, [ADR 0008](0008-restore.md)), **Sicherungen**, **Neues Schema anlegen** und **Schema löschen**
    ([ADR 0013](0013-schemas-anlegen-und-loeschen.md)). Einen eigenen Knopf zu den Einstellungen gibt es hier nicht, nur das
    Zahnrad in der Kopfleiste. Der Sicherungsordner wird in den
    Einstellungen gewählt ([ADR 0011](0011-einstellungen-und-sicherungsordner.md));
  * Aktionen sind gesperrt, solange ihre Voraussetzung fehlt (keine Auswahl, kein Zielordner, `mariadb-dump`
    nicht gefunden); der Grund steht sichtbar in der Kachel.
* **Statuskarte** (`StatusKarte.vue`) unter den Aktionen: Fortschritt der laufenden Sicherung und die abgeschlossenen
  Sicherungen und Wiederherstellungen der Sitzung, neueste zuerst. Jeder Vorgang ist **eine** anklickbare Zeile, auch bei
  mehreren Schemas („3 von 4 Schemas gesichert“, mit den misslungenen). Ein Klick öffnet die Einzelheiten je Schema
  (`LaufDialog.vue`). Abmelden leert die Liste. Der Restore-Dialog schließt sich bei Erfolg und bleibt bei Fehlern offen.
* **Mehrere Schemas** werden **nacheinander** gesichert (ein `mariadb-dump`-Prozess zugleich, wie in ADR 0003).
  Ein Fehler bei einem Schema stoppt den Lauf **nicht**; die übrigen werden weiter gesichert und das Ergebnis je
  Schema ausgewiesen. „Abbrechen“ beendet das laufende Schema und startet die übrigen nicht mehr (sie erscheinen
  als „Nicht gestartet (abgebrochen)“).
* **SVWS-Schemas:** Der SVWS-Server liefert über `GET /api/schema/liste/svws` ([ADR 0006](0006-sqlite-backup-ueber-svws-api.md))
  die Liste der SVWS-Schemas mit Datenbank-Revision (nur echte SVWS-Schemas stehen darin). Die Schemaliste zeigt daraus die
  Spalte **Revision** (bei Fremdschemas „–“) und die Kennzeichen „verdorben“ und „deaktiviert“. Der Schalter
  **„Nur SVWS-Schemas“** ist standardmäßig an und blendet alle anderen Schemas aus. Er wirkt nur, wenn die Liste vom
  Server kam: ohne Serveradresse oder bei einem Fehler (z. B. fehlende root-Rechte) werden alle Schemas gezeigt, mit
  Hinweis, und der Schalter ist gesperrt. Die Abfrage läuft bei Anmeldung, „Aktualisieren“ und nach Änderung der
  Serveradresse; der Namensvergleich ignoriert die Groß-/Kleinschreibung. Ausgeblendete Schemas verlassen die Auswahl,
  zählen aber weiter für die Namensprüfung beim Wiederherstellen.
* Die Auswahl bleibt nach „Aktualisieren“ erhalten, soweit die Schemas noch existieren.
* **Schmale Fenster** (unter etwa 960 px): Aktionsbereich unter der Liste statt daneben.
* **Wiederherstellen** wirkt auf genau ein Ziel (ADR 0008) und öffnet einen Dialog. Die Auswahl wird nur als
  Vorbelegung genutzt: genau ein ausgewähltes Schema ist das vorgeschlagene Ersetzen-Ziel; die Voreinstellung ist
  immer „neues Schema“.

## Begründung

* Die Auswahl als Grundlage vermeidet je Aktion eigene Bedienelemente in jeder Zeile und passt zu späteren
  Aktionen auf mehreren Schemas.
* Sichtbare, gesperrte Aktionen zeigen den Funktionsumfang und erklären, was noch fehlt, statt Funktionen
  zu verstecken.
* Nacheinander statt parallel hält Last und Speicherbedarf auf dem Datenbankserver vorhersagbar.
* Weiterarbeiten nach einem Fehler verhindert, dass ein defektes Schema die Sicherung aller anderen blockiert.

## Alternativen

* Schaltfläche je Zeile (bisher) → skaliert nicht auf mehrere Schemas und weitere Aktionen
* Alle Schemas parallel sichern → höhere Last, mehrere Optionsdateien und Prozesse gleichzeitig
* Abbruch des Laufs beim ersten Fehler → ein Problem in einem Schema verhindert die übrigen Sicherungen

## Konsequenzen

* Der Store `sicherung` nimmt eine Liste von Schemas entgegen und führt Ergebnisse je Schema.
* Das Ergebnis jedes Schemas muss einzeln geprüft werden; „2 von 3 erfolgreich“ ist ein gültiges Ergebnis.
* Die Statuskarte bleibt auch bei sehr vielen Schemas kurz; die lange Liste steht im Dialog.

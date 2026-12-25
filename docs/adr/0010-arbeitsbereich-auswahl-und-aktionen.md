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
* **Aktionsbereich** (`AktionenPanel.vue`):
  * zeigt die Zahl der ausgewählten Schemas oder den Hinweis, links auszuwählen;
  * bietet die verfügbaren Aktionen als Abschnitte an: **SQL-Dump** (Sicherungsordner nur zur Anzeige, gzip,
    „*n* Schemas sichern“), **SQLite-Backup** (Serveradresse nur zur Anzeige, „Als SQLite sichern“) und
    **Wiederherstellen**. Noch nicht umgesetzte Aktionen sind sichtbar, aber gesperrt und mit „folgt“ gekennzeichnet. Der Sicherungsordner wird in den
    Einstellungen gewählt ([ADR 0011](0011-einstellungen-und-sicherungsordner.md));
  * Aktionen sind gesperrt, solange ihre Voraussetzung fehlt (keine Auswahl, kein Zielordner, `mariadb-dump`
    nicht gefunden); der Grund steht als Hinweis am Knopf;
  * zeigt Fortschritt, Ergebnis je Schema und den Verlauf.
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
* Bei sehr vielen Schemas wird die Ergebnisliste lang; der Aktionsbereich scrollt mit der Seite.

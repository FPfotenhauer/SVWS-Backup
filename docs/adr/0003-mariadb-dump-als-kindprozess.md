# ADR 0003: Dump-Erzeugung mit `mariadb-dump` als Kindprozess

## Status

Accepted

## Kontext

Phase 1 soll einen SQL-Dump eines Schemas erzeugen. Der SVWS-Server nutzt MariaDB; Schemas enthalten Tabellen
mit teils sehr vielen Zeilen, Binärdaten (z. B. Fotos, Dokumente), Trigger und ggf. Routinen. Ein Dump muss
konsistent, vollständig und byte-treu für Zeichensätze sein.

## Entscheidung

* Der Dump wird vom offiziellen Werkzeug **`mariadb-dump`** erzeugt (Fallback: `mysqldump`, falls nur dieses
  installiert ist). Der Hauptprozess startet es per `child_process.spawn` **ohne Shell** und mit
  Argumentliste (keine Stringverkettung).
* Das Werkzeug wird **vorausgesetzt und nicht mitgeliefert** (entschieden). Die App sucht es im `PATH` und an üblichen Orten
  (Windows: zuerst die MariaDB des SVWS-Server-Installers unter `<Programmverzeichnis aus der Registry `HKLM\SOFTWARE\SVWSServer`>\db\mariadb\bin`, dann `C:\Program Files\MariaDB *\bin`), der Pfad ist in den Einstellungen überschreibbar. Fehlt es,
  erklärt die App das mit einem Installationshinweis; der Dump-Knopf bleibt gesperrt.
* Standardoptionen:
  * `--single-transaction` (konsistenter Stand ohne Tabellensperre; die SVWS-Tabellen sind InnoDB)
  * `--routines --triggers --events`
  * `--default-character-set=utf8mb4`
  * `--hex-blob` für Binärspalten
  * `--skip-dump-date`, damit die Schlusszeile genau `-- Dump completed` lautet
  * `--add-drop-table` (Standard) und `--databases` **nicht**, damit der Dump sich in ein beliebig benanntes
    Schema zurückspielen lässt; der Schemaname steht im Dateinamen, nicht im SQL
  * Verbindung per `--host`, `--port`, `--user` des angemeldeten Benutzers; `--ssl` nach Einstellung
* **Kennwortübergabe** nie per Kommandozeilenargument (sichtbar in der Prozessliste). Stattdessen schreibt der
  Hauptprozess eine temporäre Optionsdatei (`--defaults-extra-file`) mit Dateirechten `0600` in einem
  eigenen Verzeichnis (`0700`) unter dem Temp-Verzeichnis, übergibt sie als **erstes** Argument und löscht sie,
  sobald der Prozess die ersten Daten liefert (dann hat er sie gelesen) oder endet, in jedem Fall nach dem
  Vorgang. Ein Löschen unmittelbar nach `spawn` wäre ein Wettlauf mit dem Einlesen. Das Schema steht hinter `--`,
  damit es nie als Option gelesen wird.
* Die Ausgabe wird als **Stream** (stdout → optional gzip → Datei) geschrieben, nie komplett im Speicher
  gehalten. stderr wird gesammelt und bei Fehlern angezeigt (ohne Kennwörter).
* Ein Dump gilt nur als **erfolgreich**, wenn der Prozess mit Exitcode 0 endet **und** die letzte Zeile
  `-- Dump completed` enthält ([ADR 0005](0005-ablage-und-dateien.md)).
* Der Benutzer kann den Vorgang **abbrechen**; der Prozess wird beendet, die Teildatei gelöscht.
* Fortschritt: Eine Zeilenzahl-Schätzung (`information_schema.TABLES`) und die geschriebenen Bytes reichen für
  eine ehrliche Anzeige; ein Prozentbalken wird nur gezeigt, wenn er belastbar ist.

## Begründung

* `mariadb-dump` ist das Referenzwerkzeug, in der SVWS-Dokumentation bereits für Datensicherungen genannt und
  kennt alle Sonderfälle (Zeichensätze, generierte Spalten, Trigger, Versionskommentare).
* Ein selbst geschriebener Dump in Node müsste dieselben Fälle nachbauen; Fehler fielen erst beim Restore auf.
* Die Optionsdatei hält das Kennwort aus der Prozessliste und aus Logs heraus. `MYSQL_PWD` wäre als
  Umgebungsvariable unter Linux für andere Prozesse desselben Benutzers lesbar und gilt als veraltet.

## Alternativen

* **Dump in reinem Node** (`mysql2` + eigener SQL-Generator) → keine externe Abhängigkeit, aber hohes
  Fehlerrisiko und Wartungsaufwand
* **`mariadb-dump` mitliefern** → Lizenz- und Größenfragen, Versionspflege, Plattformvarianten; der Server-Admin
  hat das Werkzeug meist ohnehin
* **Kennwort per `--password=…`** → in der Prozessliste sichtbar
* **`MYSQL_PWD`** → s. o.
* **`mariabackup`** → physische Sicherung der gesamten Instanz, braucht Dateizugriff auf das Datenverzeichnis
  und andere Rechte; nicht schemaweise

## Konsequenzen

* Anwender müssen den MariaDB-Client installiert haben; Versionsunterschiede zwischen Client und Server werden
  in der App angezeigt (Warnung, kein Abbruch).
* Die Rechte des Benutzers entscheiden über den Umfang: Nötig sind `SELECT`, `SHOW VIEW`, `TRIGGER`, `EVENT`,
  `LOCK TABLES` und **`EXECUTE`** auf dem Schema.
* **Fehlendes `EXECUTE` führt zu einem stillen, unvollständigen Dump:** `mariadb-dump` lässt Funktionen und
  Prozeduren ohne Warnung und mit Exitcode 0 weg, die Schlusszeile ist trotzdem vorhanden (am 25.12.2026 mit
  `mariadb-dump` 11.2.6 gegen MariaDB 11.4 beobachtet). Das Kriterium „Exitcode 0 und Schlusszeile“ erkennt das
  **nicht**. Gegenmaßnahme bis auf Weiteres: das Rechtekonzept im Handbuch nennt `EXECUTE`
  ([ADR 0004](0004-anmeldung-und-zugangsdaten.md)). Fehlt ein Recht komplett, meldet das Programm einen Fehler,
  und die App zeigt ihn an. SVWS-Schemas nutzen nach dem Quelltext des Servers Trigger, aber keine Funktionen;
  der Fall betrifft sie daher vermutlich nicht, ist aber nicht ausgeschlossen.
* Tests brauchen einen Mock für das Kindprozess-Verhalten (Exitcode, abgeschnittener Dump, stderr).

## Offene Punkte

* Mindestversion von `mariadb-dump`, gegen die getestet wird (bisher: Client 11.2.6 gegen Server 11.4).
* Prüfung der Vollständigkeit über die Rechte (`SHOW GRANTS`) oder über einen Vergleich der Anzahl von
  Triggern und Routinen im Dump mit `information_schema`; dabei ist zu beachten, dass `information_schema` nur
  sichtbare Objekte zeigt.

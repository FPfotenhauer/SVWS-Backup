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
  (Windows: `C:\Program Files\MariaDB *\bin`), der Pfad ist in den Einstellungen überschreibbar. Fehlt es,
  erklärt die App das mit einem Installationshinweis; der Dump-Knopf bleibt gesperrt.
* Standardoptionen:
  * `--single-transaction` (konsistenter Stand ohne Tabellensperre; die SVWS-Tabellen sind InnoDB)
  * `--routines --triggers --events`
  * `--default-character-set=utf8mb4`
  * `--hex-blob` für Binärspalten
  * `--add-drop-table` (Standard) und `--databases` **nicht**, damit der Dump sich in ein beliebig benanntes
    Schema zurückspielen lässt; der Schemaname steht im Dateinamen, nicht im SQL
  * Verbindung per `--host`, `--port`, `--user` des angemeldeten Benutzers; `--ssl` nach Einstellung
* **Kennwortübergabe** nie per Kommandozeilenargument (sichtbar in der Prozessliste). Stattdessen schreibt der
  Hauptprozess eine temporäre Optionsdatei (`--defaults-extra-file`) mit Dateirechten `0600` in ein
  Verzeichnis des Benutzers, übergibt sie als **erstes** Argument und löscht sie unmittelbar nach dem Start
  des Prozesses und im Fehlerfall. Unter Windows gilt dasselbe mit einer Datei im Benutzerprofil.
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
* Die Rechte des Benutzers entscheiden über den Umfang: Für Routinen/Events/Trigger sind zusätzliche Rechte nötig
  (`SELECT`, `SHOW VIEW`, `TRIGGER`, `EVENT`; Routinen über `mysql.proc`-Leserecht). Fehlen sie, meldet
  `mariadb-dump` das; die App zeigt die Meldung und markiert den Dump **nicht** als vollständig.
* Tests brauchen einen Mock für das Kindprozess-Verhalten (Exitcode, abgeschnittener Dump, stderr).

## Offene Punkte

* Mindestversion von `mariadb-dump`, gegen die getestet wird.

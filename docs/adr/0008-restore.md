# ADR 0008: Wiederherstellen (Restore)

## Status

Accepted. Phase 1 (SQL-Restore) ist umgesetzt und gegen MariaDB 11.4 geprüft. Der SQLite-Restore über die API
(Phase 2) ist umgesetzt und gegen einen Testserver (Mock) geprüft; ein Lauf gegen einen echten SVWS-Server steht aus.

## Kontext

Eine Sicherung ist nur so gut wie ihre Wiederherstellung. SVWS-Backup soll deshalb nicht nur Dumps erzeugen,
sondern sie auch zurückspielen ([ADR 0001](0001-ziel-umfang-phasen.md)). Ein Restore kann Schuldaten
unwiderruflich überschreiben und braucht deshalb deutlich mehr Schutz als ein Backup.

Der Dump aus [ADR 0003](0003-mariadb-dump-als-kindprozess.md) enthält keinen `CREATE DATABASE`/`USE`-Befehl und
`DROP TABLE IF EXISTS` je Tabelle. Tabellen, die im Dump nicht vorkommen, blieben bei einem Restore in ein
vorhandenes Schema unberührt liegen – das Ergebnis wäre ein Mischstand.

## Entscheidung

### Umfang

* **Phase 1:** Restore eines SQL-Dumps (`.sql`, `.sql.gz`) mit dem Client **`mariadb`** (vorausgesetzt wie
  `mariadb-dump`; Fallback `mysql`), als Kindprozess ohne Shell, Kennwort per temporärer Optionsdatei wie in
  ADR 0003. Der Dump wird als Stream (Datei → ggf. gunzip → stdin) übergeben, nie vollständig geladen.
* **Phase 2:** Restore eines SQLite-Backups (`.sqlite` oder `.zip` mit genau einer SQLite-Datei) über die
  API des SVWS-Servers. Der Server bietet dafür zwei Endpunkte (geprüft im Quellcode des SVWS-Servers,
  `APIPrivilegedSchema` und `APIDatabase`, Stand Dezember 2026):

  | Endpunkt | Zugang | Wirkung |
  |---|---|---|
  | `POST /api/schema/root/import/sqlite/{schema}` | MariaDB-Benutzer mit Recht, Schemas und Benutzer anzulegen (in der Praxis root) | Legt das Schema an, **ersetzt ein vorhandenes gleichen Namens**, legt den Datenbankbenutzer des Schemas an |
  | `POST /db/{schema}/import/sqlite` | SVWS-Admin des Schemas bzw. Kompetenz „SQLite-Import“ | Leert das **vorhandene** Schema und importiert hinein |

  Beide erwarten `multipart/form-data` mit dem Teil `database` (SQLite-Datei oder ZIP, erkannt an den
  Magic-Bytes; ZIP erst nach Version 1.5.1, daher entpackt die App es selbst). Der Root-Endpunkt braucht zusätzlich die Teile `schemaUsername` und `schemaUserPassword` für den
  Datenbankbenutzer des neuen Schemas. Antwort: JSON (`OperationResponse`) mit dem Log; 200 bei Erfolg, 500
  mit Log bei Fehlschlag, 400 bei reserviertem Schemanamen, 403 ohne Berechtigung.
* **Wahl des Endpunkts:** SVWS-Backup nutzt den **Root-Endpunkt** (`/api/schema/root/import/sqlite/{schema}`).
  Er passt zur Anmeldung mit dem MariaDB-Benutzer ([ADR 0004](0004-anmeldung-und-zugangsdaten.md)) und deckt
  beide Zielarten ab (neues Schema, vorhandenes ersetzen), analog zu ADR 0017 in SVWS-Import. Der
  Schema-Endpunkt (`/db/{schema}/import/sqlite`) wird nicht verwendet; er bräuchte eine SVWS-Anmeldung.
* **Benutzer des Schemas:** Der Root-Import legt einen Datenbankbenutzer an. Die Oberfläche fragt dessen Namen
  und Kennwort im Restore-Dialog ab (Vorschlag: Name = Schemaname; Kennwortgenerator und -prüfung), zeigt sie
  nach dem Restore **einmal** an und hält sie nie im Speicher des Renderers über den Dialog hinaus. Wird ein
  vorhandenes Schema ersetzt, ist zu klären, ob ein bestehender Benutzer dieses Namens erhalten bleibt
  (siehe Offene Punkte).
* **Upload:** Der Hauptprozess sendet die Datei als Stream von der Platte (z. B. `fs.openAsBlob` bzw. Stream-Body
  in `FormData`), nie über den Renderer.

### Ziel und Schutz

* **Standardziel ist ein neues Schema.** Die App schlägt einen freien Namen vor (`<schema>_restore_<JJJJMMTT>`);
  sie legt es mit `CREATE DATABASE … CHARACTER SET utf8mb4` an und spielt dort ein. Das ist der sichere Weg:
  prüfen, dann bei Bedarf umbenennen oder umziehen.
* **Überschreiben eines vorhandenen Schemas** ist ein eigener, bewusst erschwerter Weg:
  1. Anwender wählt „Vorhandenes Schema ersetzen“ und das Zielschema.
  2. Die App zeigt Größe, Tabellenzahl und letzte Änderung des Ziels und fordert, dass der Name des
     Schemas **eingetippt** wird.
  3. Vorher wird eine **Sicherheitssicherung** des Ziels angeboten und ist **standardmäßig angehakt**
     (Dump nach ADR 0003 in den Zielordner). Schlägt sie fehl, wird nicht fortgefahren.
  4. Das Ziel wird per `DROP DATABASE` + `CREATE DATABASE` geleert, nicht nur Tabelle für Tabelle
     überschrieben, damit kein Mischstand entsteht.
* **Vorabprüfung der Datei** vor jeder Änderung: Endung, gzip-Lesbarkeit, Schlusszeile `-- Dump completed`.
  Dateien ohne diese Zeile (abgebrochene Dumps, [ADR 0005](0005-ablage-und-dateien.md)) werden abgelehnt;
  eine Ausnahme gibt es nicht.
* Bei SQLite-Sicherungen übernimmt der Server den Import; die App zeigt dessen Log an (Antwort
  `OperationResponse`), auch bei Fehlschlag.
* Die App zeigt vor dem Einspielen die Revision der Sicherung und die des Servers und bietet danach das Anheben an
  (siehe „Revision und gelöschte Schemas“).
* **Abbruch und Fehler:** Bei einem Fehler mitten im Restore bleibt das Zielschema in unbekanntem Zustand. Die
  App sagt das deutlich, löscht ein **neu angelegtes** Schema auf Wunsch wieder und löscht ein
  **ersetztes** Schema nie von selbst (die Sicherheitssicherung ist der Rückweg).
* Systemschemas (`mysql`, `information_schema`, `performance_schema`, `sys`) sind als Ziel gesperrt.
* Ein laufender SVWS-Server auf dem Zielschema wird nicht erkannt. Die App warnt beim Überschreiben, dass der
  Server vorher zu stoppen oder das Schema ihm zu entziehen ist.
* Je Restore wird eine Zeile in die Statuskarte geschrieben (Quelle, Ziel, Ergebnis, ohne Zugangsdaten).

## Begründung

* Neues Schema als Standard macht den häufigsten Fall (Probe, Migration, Katastrophenfall auf frischem
  Server) ungefährlich.
* Namen eintippen, Sicherheitssicherung und Ablehnen unvollständiger Dumps decken die drei realen Fehler ab:
  falsches Ziel, kein Rückweg, kaputte Quelle.
* `DROP DATABASE` statt Überschreiben vermeidet Mischstände aus alten und neuen Tabellen.

## Alternativen

* Restore nur über die Kommandozeile dokumentieren → ein Backup-Werkzeug ohne Restore lädt zu ungetesteten
  Sicherungen ein
* Restore direkt in das vorhandene Schema ohne Leeren → Mischstand
* Restore in Node mit eigener SQL-Ausführung → dieselben Nachteile wie ein eigener Dump (ADR 0003)
* Automatischer Rollback bei Fehler → würde ein zweites, ungetestetes Backup/Restore-Gespann voraussetzen; die
  Sicherheitssicherung ist einfacher und nachvollziehbar

## Konsequenzen

* Die Oberfläche braucht einen Restore-Bereich mit Dateiwahl, Zielwahl und den Bestätigungsschritten.
* Der Hauptprozess führt hier **schreibende und zerstörende** Anweisungen aus (`CREATE DATABASE`,
  `DROP DATABASE`); die IPC-Operation `restoreStarten` validiert Schemanamen streng
  (`[A-Za-z0-9_]{1,64}`, mit Anführungszeichen maskiert) und bekommt eigene Tests.
* Der MariaDB-Benutzer braucht weitergehende Rechte ([ADR 0004](0004-anmeldung-und-zugangsdaten.md));
  fehlende Rechte werden vor dem ersten Schreibzugriff gemeldet, soweit abfragbar (`SHOW GRANTS`).
* Große Restores dauern lange; Fortschritt anhand der gelesenen Bytes der Quelldatei.

## Umsetzung Phase 1 (SQL-Restore)

* **Quelle:** Dateien (`.sql`, `.sql.gz`) aus dem Sicherungsordner ([ADR 0011](0011-einstellungen-und-sicherungsordner.md))
  oder eine per Dateidialog gewählte Datei. Der Hauptprozess spielt nur Dateien ein, die er selbst angeboten hat
  (`erlaubteQuellen`); der Renderer kann keinen beliebigen Pfad vorgeben.
* **Vorprüfung:** Endung, lesbares gzip und Abschlusszeile `-- Dump completed`. Unvollständige Dateien werden vor
  dem ersten Schreibzugriff abgelehnt.
* **Ziel:** Standard ist ein **neues Schema** (Name wird vorgeschlagen und geprüft, ein vorhandener Name wird
  abgelehnt). **Ersetzen** erfordert die Eingabe des Schemanamens (im Hauptprozess erzwungen) und legt standardmäßig
  vorher eine **Sicherheitssicherung** an; ersetzt wird per `DROP DATABASE` + `CREATE DATABASE … utf8mb4`.
  Systemschemas sind als Ziel gesperrt. Bei genau einem ausgewählten Schema wird es als Ersetzen-Ziel vorbelegt,
  die Voreinstellung bleibt „neu“.
* **Quellschema genannt:** MariaDB speichert Trigger und Routinen mit den Namen, wie sie geschrieben wurden; ein Dump
  schreibt `quelle`.`tabelle` nicht um. Würde ein solcher Dump unter anderem Namen eingespielt, änderte er das
  **Quellschema**. Die Vorprüfung liest die Kopfzeile (`-- Host: … Database: <Schema>`) und sucht in den
  Nicht-Daten-Zeilen nach dem ausdrücklich genannten Quellschema; bei einem Treffer ist das Einspielen nur unter dem
  ursprünglichen Namen möglich (im Hauptprozess erzwungen, die Oberfläche zeigt den Grund). Nicht erkannt werden
  Dumps ohne Kopfzeile.
* **Einspielen:** `mariadb --defaults-extra-file=… --default-character-set=utf8mb4 --max-allowed-packet=256M
  --database=<Schema>`; die Datei kommt über stdin (bei `.gz` entpackt). Fortschritt nach gelesenen Bytes.
* **Fehler:** Das Ergebnis meldet `schemaUnvollstaendig`, `neuAngelegt` und ggf. den Pfad der Sicherheitssicherung.
  Ein in derselben Sitzung neu angelegtes, fehlgeschlagenes Schema kann mit einem Klick wieder gelöscht werden;
  fremde Schemas lehnt der Hauptprozess ab.
* **Sperren:** Dump und Restore laufen nie gleichzeitig; Abmelden und Ordnerwechsel sind währenddessen gesperrt.
* **Geprüft** (Wegwerf-MariaDB 11.4 in Docker): Round-Trip mit identischem `CHECKSUM TABLE`, Triggern, Routinen,
  Umlauten und Binärdaten; Fehler mitten im Import; abgeschnittene gzip-Datei; fehlende Rechte; Abbruch.

## Umsetzung Phase 2 (SQLite-Restore über die API)

* **Endpunkt:** `POST /api/schema/root/import/sqlite/{schema}` (multipart: `database`, `schemaUsername`,
  `schemaUserPassword`), Basic Auth mit dem MariaDB-Benutzer der Sitzung (root-Rechte). Der Server **legt Schema und
  Administrator-Benutzer neu an** (`recreateDB`) und **ersetzt dabei ein vorhandenes Schema ohne Rückfrage**; er sperrt
  das Schema währenddessen. Antwort: `{success, log[]}`; 200 bei Erfolg, 500 mit Log bei Fehlern, 400 bei reserviertem
  Namen, 403 ohne Berechtigung.
* **Quelle:** `.sqlite`, `.sqlite3`, `.db` (Kennung „SQLite format 3“) oder `.zip` (genau eine SQLite-Datei, vom Server
  ausgepackt). Die Dateien erscheinen in derselben Liste wie die SQL-Sicherungen (Spalte „Format“); das Format
  bestimmt den Weg. Der `mariadb`-Client wird dafür nicht gebraucht, dafür die Serveradresse (Einstellungen).
* **Ziel:** wie in Phase 1 standardmäßig ein neues Schema. Da der Server ein vorhandenes Schema stillschweigend ersetzt,
  prüft die App den Namen **vor** dem Aufruf über die MariaDB-Sitzung: „neu“ verlangt ein nicht vorhandenes Schema,
  „ersetzen“ ein vorhandenes plus Bestätigung durch Eintippen des Namens (im Hauptprozess erzwungen).
* **Sicherheitssicherung** beim Ersetzen (Standard an): SQLite-Export des aktuellen Schemas über die API in den
  Sicherungsordner, bevor etwas hochgeladen wird. Schlägt sie fehl, wird nichts verändert.
* **Administrator des Schemas:** Benutzername und Kennwort verlangt die API; die App fragt sie im Dialog ab (nicht
  `root`, Kennwort wird nicht gespeichert, nach dem Vorgang aus der Oberfläche gelöscht, nur im Hauptprozess und im
  Upload, nie in Meldungen).
* **Upload** als Stream (kein Laden der Datei in den Speicher der App). Der Server hält die Datei im Speicher; sehr
  große Sicherungen belasten ihn (offener Punkt unten). Danach wartet die App bis zu 60 Minuten auf die Antwort.
* **Zustand nach Fehlern:** Wurde der Upload nicht vollständig gesendet, ist nichts verändert. Nach vollständigem Upload
  gilt das Schema als unvollständig (der Server kann es schon gelöscht oder halb angelegt haben); bei „neu“ kann es
  mit einem Klick gelöscht werden, bei „ersetzen“ nennt die Meldung die Sicherheitssicherung. Ein Abbruch beendet nur
  die Verbindung; der Server kann den Import trotzdem zu Ende führen, der Zustand ist dann unklar (so wird es gemeldet).
* **Geprüft:** 21 Tests gegen einen lokalen Testserver (multipart-Aufbau und `Content-Length`, Bestätigungen,
  Sicherheitssicherung, Fehlerstatus, Kennwörter in Meldungen, Abbruch, Zeitablauf).

## Revision und gelöschte Schemas

* **Gelöschte Schemas** (`GeloeschteDialog.vue`): Schemas mit Sicherungen im Sicherungsordner, die nicht in der
  vollständigen Schemaliste stehen (auch ausgeblendete zählen als vorhanden). Der Restore-Dialog öffnet sich mit der
  neuesten Sicherung, dem Ziel „neues Schema“ und dem ursprünglichen Namen. Sicherungen von einem anderen Datenbankserver
  werden angeboten, aber gekennzeichnet.
* **Revision der Sicherung:** gelesen aus der Datei (`Schema_Status` im SQL-Dump bzw. in der SQLite-Datei per
  `node:sqlite`), sonst aus den Metadaten ([ADR 0012](0012-ablage-je-schema-und-metadaten.md)); ein ZIP wird dafür entpackt ([ADR 0013](0013-schemas-anlegen-und-loeschen.md)).
  **Revision des Servers:** `GET /status/db/revision`, ohne Zugangsdaten.
* **SQL-Dump:** Nach dem Einspielen liest die App die Revision aus dem Schema. Ist sie kleiner als die des Servers, fragt
  sie, ob angehoben werden soll, und ruft erst nach Zustimmung `POST /api/schema/update/{schema}` auf (Basic Auth mit dem
  MariaDB-Benutzer). Der Hauptprozess lässt das nur für Schemas zu, die in dieser Sitzung wiederhergestellt wurden. Als
  gelungen gilt es erst, wenn die Revision im Schema danach höher ist.
* **SQLite:** `importSQLite2Schema` ruft den Import mit `maxUpdateRevision = -1` auf, der Server hebt also **immer** auf die
  neueste Revision an. Die App sagt das vor dem Start. Ist die Sicherung neuer als der Server, wird sie gesperrt, weil er
  das Schema nur mit den ihm bekannten Tabellen anlegt.
* **Herkunft und Prüfung:** Verhalten der Endpunkte aus dem Quelltext des SVWS-Servers (Stand 23.12.2026). Dump, Löschen,
  Restore, Lesen der Revision, Anheben (78 auf 80) und Einrichten sind mit SVWS-Server 1.5.1 und MariaDB 11.4 in
  Wegwerf-Containern geprüft, mit leeren Schemas ohne Schuldaten.

## Einrichten am SVWS-Server

* **Anlass:** Steht das wiederhergestellte Schema laut `GET /api/schema/liste/svws` nicht in der Serverkonfiguration, fragt
  die App, ob es eingerichtet werden soll, nach der Frage zum Anheben. Ist das Anheben gescheitert, stellt sie die Frage nicht
  von selbst. Ist der Stand nicht feststellbar (keine root-Rechte, kein Server), fragt sie nicht.
* **Aufruf:** `POST /api/schema/root/import/existing/{schema}` mit Benutzername und Kennwort als JSON. Der Server legt einen
  unbekannten Datenbankbenutzer an und gibt ihm alle Rechte auf das Schema; das Kennwort eines vorhandenen ändert er nicht.
* **Vorabprüfung:** Der Server vergibt die Rechte, bevor er sich mit dem Kennwort anmeldet. Ein Tippfehler würde also Rechte
  hinterlassen. Deshalb prüft die App vorher mit `/api/schema/root/user/{user}/exists` und `/api/schema/root/user/checkpwd`.
* **Grenzen:** Der Hauptprozess lässt das nur für Schemas zu, die in dieser Sitzung wiederhergestellt wurden. `root` ist als
  Schema-Benutzer gesperrt. Das Kennwort wird nach dem Absenden aus dem Dialog gelöscht und aus Fehlermeldungen entfernt.

## Offene Punkte

* Verhalten nach einem Fehler mitten im Anheben an einer echten Serverinstanz prüfen, ebenso das Anheben großer Schemas.

* Rechte für den Restore: `CREATE`, `DROP`, `ALTER`, `INSERT` usw. auf dem Zielschema; fehlende Rechte werden beim
  Ausführen gemeldet (kein `SHOW GRANTS`-Vorab-Check).

* Verhalten von `/api/schema/root/import/sqlite/{schema}` an einer echten Serverversion: Der Quelltext zeigt, dass
  Schema und Administrator neu angelegt werden; ob bestehende weitere Schema-Benutzer erhalten bleiben und was bei
  einem Fehler übrig bleibt, ist an einer Testinstanz zu prüfen.
* Der Server nimmt den Upload als Byte-Array entgegen (keine Streaming-Verarbeitung, kein erkennbares
  Größenlimit im Endpunkt). Sehr große Sicherungen belasten den Server-Speicher; ein praktisches Limit ist zu
  messen und im Handbuch zu nennen.
* Das Verhalten ist gegen die konkrete Serverversion zu prüfen; die Endpunkte stammen aus dem Entwicklungsstand
  des SVWS-Servers.
* Ob ein Restore in ein anderes Schema einer anderen Instanz (Server-zu-Server) eigene Hinweise braucht.
* Ob Rechteprüfung per `SHOW GRANTS` zuverlässig genug ist oder der Fehler erst beim Ausführen gemeldet wird.

# ADR 0004: Anmeldung mit MariaDB-Benutzer und Umgang mit Zugangsdaten

## Status

Proposed

## Kontext

Anders als SVWS-Import meldet sich SVWS-Backup nicht mit einem SVWS-Benutzer an, sondern mit einem
**MariaDB-Benutzer**. Das ist für beide Phasen passend:

* Phase 1 braucht ohnehin einen Datenbankbenutzer für `mariadb-dump`.
* Der SQLite-Export des SVWS-Servers (`GET /api/schema/export/{schema}/sqlite`) steht nach der
  SVWS-Dokumentation allen MariaDB-Administratoren mit Lese- und Schreibrechten auf das Schema offen
  (Basic Auth mit dem MariaDB-Benutzer).

Der MariaDB-Benutzer ist deutlich mächtiger als ein SVWS-Benutzer. Seine Zugangsdaten verdienen mindestens die
Sorgfalt von SVWS-Import ADR 0011 und ADR 0017 (root-Zugang).

## Entscheidung

### Anmeldung

* Die Anmeldemaske fragt **Host**, **Port** (Standard 3306), **Benutzer** und **Kennwort** der MariaDB ab.
  In Phase 2 kommt die **Server-URL** des SVWS-Servers hinzu.
* „Anmelden“ ist ein **Verbindungstest** im Hauptprozess (Verbindung öffnen, `SELECT 1`, Verbindung schließen).
  Erst danach wechselt die Oberfläche in den Arbeitsbereich.
* Die **Schemaliste** kommt aus `information_schema.SCHEMATA` und zeigt nur Schemas, auf die der Benutzer
  Zugriff hat. Systemschemas (`mysql`, `information_schema`, `performance_schema`, `sys`) werden ausgeblendet.
  Welche Schemas SVWS-Schemas sind, wird nicht geraten; die Liste ist filterbar, und die Erkennung anhand einer
  SVWS-typischen Tabelle ist offen (siehe unten).
* Backup und Anmeldung nutzen ausschließlich **lesende** Anweisungen (`SELECT`, `SHOW`). Schreibende Zugriffe gibt es nur im Restore ([ADR 0008](0008-restore.md)) und erst nach dessen Bestätigungen.

### Zugangsdaten

* Das Kennwort liegt **nur im Arbeitsspeicher des Hauptprozesses**, nie im Renderer, nie in Pinia, nie im
  `localStorage`. Der Hauptprozess hält genau eine Sitzung; der Renderer erhält nach der Anmeldung nur Host, Port, Benutzer und Serverversion, keine Zugangsdaten.
* Gespeichert werden nur Host, Port, Benutzer und Server-URL – **kein Kennwort**. Der Datenbankserver (Host und Port)
  steht in den Einstellungen ([ADR 0011](0011-einstellungen-und-sicherungsordner.md)) und belegt die Anmeldemaske vor;
  der Benutzer der letzten Anmeldung liegt im `localStorage`.
* „Kennwort merken“ ist in Phase 1 **nicht** vorgesehen. Falls gewünscht, dann wie in SVWS-Foto ADR 0006:
  Electron `safeStorage`, nur mit echtem Schlüsselspeicher, gebunden an Host/Port/Benutzer.
* Kennwörter erscheinen **nie** in Logs, Fehlermeldungen, Exportdateien oder IPC-Fehlern. Fehlertexte aus
  Kindprozess und Treiber werden vor der Anzeige bereinigt.
* **Abmelden** und Beenden der App verwerfen die Zugangsdaten und beenden laufende Vorgänge nach Rückfrage.
* **Verschlüsselung:** Die Maske hat keine Auswahl dazu; TLS zur MariaDB steht in den Einstellungen
  ([ADR 0011](0011-einstellungen-und-sicherungsordner.md)) und gilt ab der nächsten Anmeldung: **automatisch**
  (`localhost`/`127.0.0.1`/`[::1]` ohne TLS, jeder andere Host mit TLS und geprüftem Zertifikat), **immer TLS** oder
  **nie TLS**. Dazu die Freigabe eines selbst signierten Datenbankzertifikats (nur mit TLS). Der Hauptprozess nimmt
  TLS-Angaben nur aus den Einstellungen, nicht aus der Oberfläche. Die Client-Programme laufen immer über TCP
  (`protocol=tcp`), damit `localhost` nicht auf den Unix-Socket eines anderen Servers fällt.
* **Selbstsignierte Zertifikate des SVWS-Servers** (SQLite-Sicherung): nur nach ausdrücklicher Freigabe in den
  Einstellungen, gebunden an die Serveradresse ([ADR 0006](0006-sqlite-backup-ueber-svws-api.md)).

## Begründung

* Ein Verbindungstest beim Anmelden liefert falsche Eingaben sofort und verhindert halb gestartete Vorgänge.
* Ohne Kennwort im Renderer kann eine Schwachstelle in der Oberfläche (z. B. durch fremde Texte) es nicht
  auslesen.
* Dass der Benutzer sein Kennwort pro Sitzung neu eingibt, ist beim Umgang mit Datenbankzugängen
  angemessen.

## Alternativen

* Kennwort im Renderer halten und bei jedem Aufruf mitschicken → größere Angriffsfläche
* Kennwort im Klartext in Einstellungen → nicht akzeptabel
* Anmeldung mit SVWS-Benutzer → reicht für Phase 1 nicht (Datenbankzugriff nötig)
* Eigene Benutzerverwaltung der App → unnötig, die Datenbank ist die maßgebliche Instanz

## Konsequenzen

* Der Anwender braucht einen MariaDB-Benutzer mit passenden Rechten; die App prüft nicht alle Rechte
  im Voraus, sondern meldet Fehlschläge verständlich.
* Der Hauptprozess braucht einen Treiber für Verbindungstest und Abfragen (z. B. `mariadb` Connector/Node.js)
  zusätzlich zu `mariadb-dump`.
* Das Handbuch muss ein Rechtekonzept für einen **eigenen Sicherungsbenutzer** empfehlen
  (Backup: `SELECT`, `SHOW VIEW`, `TRIGGER`, `EVENT`, `LOCK TABLES` und `EXECUTE` auf das Schema; Phase 2 laut Server-Doku
  Lese- und Schreibrechte; Restore zusätzlich `CREATE`, `DROP`, `ALTER`, `INSERT`, `INDEX`, `REFERENCES`,
  `CREATE ROUTINE`, `ALTER ROUTINE`, `CREATE VIEW`), statt `root` zu verwenden. Empfohlen sind zwei getrennte
  Benutzer für Sicherung und Wiederherstellung.

## Offene Punkte

* Erkennung eines SVWS-Schemas in **Phase 1** (Marker-Tabelle) und Anzeige der Schemaversion. In Phase 2 liefert
  `GET /api/schema/liste/svws` beides ([ADR 0006](0006-sqlite-backup-ueber-svws-api.md)).
* Ob Phase 2 dieselbe Anmeldung wiederverwendet oder die Server-URL erst bei Bedarf abfragt.

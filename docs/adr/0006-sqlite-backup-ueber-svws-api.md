# ADR 0006: SQLite-Backup über die API des SVWS-Servers (Phase 2)

## Status

Accepted (Export und Restore umgesetzt; zum Restore siehe [ADR 0008](0008-restore.md))

## Kontext

Der SVWS-Server erzeugt SQLite-Sicherungen eines Schemas selbst. Nach der SVWS-Dokumentation
(Datensicherung) geht das per API:

```bash
curl --user "MARIADBUSER:PASSWORT" -k -X GET \
  "https://SERVER:PORT/api/schema/export/SCHEMA_NAME/sqlite" \
  -H 'accept: application/vnd.sqlite3' --output BACKUP.sqlite
```

Berechtigt sind MariaDB-Administratoren mit Lese- und Schreibrechten auf das Schema sowie SVWS-Benutzer mit der
Berechtigung für Datensicherung. Das Format ist das, das der AdminClient importieren kann.

## Entscheidung

* Phase 2 ruft `GET /api/schema/export/{schema}/sqlite` mit `Accept: application/vnd.sqlite3` und **Basic Auth
  mit dem MariaDB-Benutzer** aus [ADR 0004](0004-anmeldung-und-zugangsdaten.md) auf.
* Der Aufruf läuft im **Electron-Hauptprozess** (`fetch`/`undici`), nicht im Renderer. Die Antwort wird als
  Stream in `<name>.part` geschrieben ([ADR 0005](0005-ablage-und-dateien.md)); es wird nichts komplett in den
  Speicher geladen.
* Der Aufruf bekommt einen **langen, konfigurierbaren Timeout** (Export großer Schemas dauert Minuten) und ist
  abbrechbar.
* Die Server-URL wird einmal abgefragt (Schema bleibt aus Phase 1 gewählt). Erlaubt sind nur `http(s)`-Adressen
  ohne Parameter und Fragment. Eine mit SVWS-Tools bereitgestellte Vorbelegung (`svws-tools-config.js`) wird in
  der Desktop-App nicht ausgewertet; die Adresse wird manuell eingegeben.
* HTTP-Fehler werden verständlich übersetzt: 401 (Zugang), 403 (fehlende Berechtigung), 404 (Schema unbekannt),
  5xx (Serverfehler), Netzfehler/TLS.
* Der Export gibt es auch als ZIP (`GET /api/schema/export/{schema}/zip`, `application/zip`). Die Sicherung
  bietet beide Formen an: standardmäßig die **SQLite-Datei** (`.sqlite`), auf Wunsch (Haken „Als ZIP-Archiv speichern“)
  das **ZIP** (`<schema>_<Datum>_<Zeit>.zip`, Accept `application/zip`, Prüfung auf die ZIP-Kennung). Der Restore
  akzeptiert beide Formen ([ADR 0008](0008-restore.md)).
* Die **Schemaliste** in Phase 2 kommt von `GET /api/schema/liste/svws` (SVWS-Schemas mit Versionsinformationen,
  erfordert root-Rechte, 403 sonst). Damit ist die Erkennung eines SVWS-Schemas für Phase 2 gelöst; für Phase 1
  bleibt sie offen ([ADR 0004](0004-anmeldung-und-zugangsdaten.md)).
* Dieselbe Adapterschicht kapselt den Restore-Upload (`POST /api/schema/root/import/sqlite/{schema}`).
* Der SQLite-Export und der Restore sind die Serverfunktionen, die SVWS-Backup nutzt. Gegen Änderungen schützt eine
  **dünne Adapterschicht** (`electron/svwsApi.cjs`), die den Pfad an einer Stelle kennt.
* **Selbstsignierte Zertifikate** wie in ADR 0004 nur nach ausdrücklicher Freigabe je Server.

## Begründung

* Der SVWS-Server liefert das SQLite-Format autoritativ; es nachzubauen wäre fehleranfällig.
* Im Hauptprozess entfallen CORS-Probleme (der Server antwortet mit `Access-Control-Allow-Origin: *` zusammen
  mit Zugangsdaten, was Chromium ablehnt; siehe SVWS-Foto ADR 0002) und die Speichergrenze des Renderers.
* Dieselbe Anmeldung und derselbe Dateiweg wie in Phase 1 halten die Oberfläche klein.

## Alternativen

* **Aufruf im Renderer per Axios** (wie SVWS-Import) → CORS-Korrektur nötig, großes Blob im Speicher
* **SVWS-Benutzer statt MariaDB-Benutzer** → schemaabhängige Anmeldung, Berechtigung „Datensicherung“ nötig;
  kann später zusätzlich angeboten werden
* **SQLite selbst aus MariaDB erzeugen** → Format und Schemaabbildung gehören dem SVWS-Server

## Konsequenzen

* Das Werkzeug ist an die Version des SVWS-Servers gekoppelt, die den Endpunkt anbietet. Die unterstützte
  Mindestversion wird im Handbuch genannt.
* Das Backup belastet den Server (Erzeugung dort); die Doku empfiehlt `localhost` für Geschwindigkeit. Die App
  weist darauf hin, wenn sie nicht auf dem Server läuft.
* Anmeldedaten gehen per Basic Auth über die Leitung; bei `http://` wird gewarnt (ADR 0004).

## Umsetzung

* `electron/svwsApi.cjs` kapselt Pfad, Adressprüfung, Fehlerübersetzung und den Sicherungsdienst. Verwendet werden
  die Node-Module `http`/`https` (kein zusätzliches Paket); Aufrufe nur im Hauptprozess.
* **Anmeldung:** Basic Auth mit dem MariaDB-Benutzer der Sitzung. Das Kennwort steht nur in der Kopfzeile und wird aus
  Fehlermeldungen entfernt. **Weiterleitungen werden nicht befolgt**, damit keine Zugangsdaten woandershin gehen.
* **Serveradresse:** in den Einstellungen ([ADR 0011](0011-einstellungen-und-sicherungsordner.md)), in der Entwicklung
  vorbelegt aus `VITE_SVWS_URL`. Geprüft wird vor jedem Aufruf (nur `http(s)`, keine Zugangsdaten, Parameter, Anker).
* **Zertifikat:** Ein selbst signiertes Zertifikat wird nur nach ausdrücklicher Freigabe akzeptiert; die Freigabe
  hängt an der Origin (Schema, Host, Port) der gespeicherten Adresse und entfällt bei einer anderen Adresse.
* **Ablauf je Schema:** Stream nach `<name>.part`, SHA-256, Ablage ohne Überschreiben als
  `<schema>_<JJJJ-MM-TT>_<HHMMSS>.sqlite` (Rechte 0600). Verworfen wird bei HTTP-Fehler, abgebrochener oder
  unvollständiger Übertragung (`Content-Length`) und wenn die Antwort nicht mit der SQLite-Kennung beginnt.
* **Zeitlimit:** 15 Minuten ohne Daten vom Server (das Erzeugen großer Schemas dauert); abbrechbar.
* Mehrere Schemas laufen nacheinander mit demselben Ablauf und Verlauf wie der SQL-Dump
  ([ADR 0010](0010-arbeitsbereich-auswahl-und-aktionen.md)). Dump, SQLite-Sicherung und Restore laufen nie gleichzeitig.
* Der Restore (`importieren`) nutzt dieselbe Adapterschicht, denselben Zugang und dieselbe Zertifikatsfreigabe.
* Geprüft mit Tests gegen einen lokalen HTTP-Server (Statuscodes, Auth-Kopf, Abbruch, Timeout, Abbruch der
  Übertragung, Nicht-SQLite-Antwort) und einem selbst signierten HTTPS-Server (ohne Freigabe abgelehnt, mit Freigabe
  geladen). Ein Lauf gegen einen echten SVWS-Server steht noch aus.

## Offene Punkte

* Der Export-Endpunkt dokumentiert nur 200 und 403; Fehlerantwort (JSON oder Text) und weitere Statuscodes
  sind an einer echten Serverversion zu prüfen (OpenAPI des Servers, vgl. `openapi:update` in SVWS-Import).
* Ob der Server den Dateinamen im `Content-Disposition`-Header liefert und die App ihn übernimmt.

# ADR 0013: Schemas anlegen und löschen

## Status

Accepted

## Kontext

Neben Sichern und Wiederherstellen sollen Schemas auch neu angelegt und gelöscht werden können. Beim Löschen müssen die
Sicherungen erhalten bleiben.

## Entscheidung

* **Anlegen auf drei Wegen**, immer als neues Schema und mit Eintrag in der Serverkonfiguration:
  1. **Leer mit Schulnummer** (siehe unten), danach `POST /api/schema/create/{schema}/init/{schulnummer}`. Vorher sucht die App
     die Schulnummer im Katalog des Servers (`/api/schema/liste/kataloge/schulen`), damit kein Schema ohne Schule entsteht.
  2. **SQLite-Backup** über den Import des SVWS-Servers.
  3. **MariaDB-Dump** über den Client `mariadb`, danach Einrichten am Server und die Frage zum Anheben
     ([ADR 0008](0008-restore.md)). Scheitert nur das Einrichten, bleibt das Schema und es lässt sich nachholen.
* **ZIP** (`zip.cjs`): Ob ein Archiv einen SQL-Dump oder eine SQLite-Datenbank enthält, entscheidet der Inhalt; das gilt auch beim
  Wiederherstellen. Es muss genau eine Sicherung enthalten. SQL wird als Strom entpackt. SVWS-Server
  1.5.1 lehnt Archive beim Import ab, neuere nehmen nur solche mit genau einer Datei `*.sqlite`. Die App entpackt SQLite deshalb
  immer selbst in ein temporäres Verzeichnis und löscht es danach.
* **Leeres Schema über den SVWS-Server:** `POST /api/schema/root/create/{schema}` mit Benutzername und Kennwort als JSON. Nur der
  Server kann die Tabellen einer Revision erzeugen; er trägt das Schema auch in seine Konfiguration ein.
  * Vorher prüft die App: Name frei, root-Rechte, Kennwort eines vorhandenen Datenbankbenutzers, und dass der Server keine
    SVWS-Schemas nennt, die in der angemeldeten Datenbank fehlen (sonst nutzt er eine andere Datenbank).
  * Als gelungen gilt es erst, wenn die Revision im neuen Schema der angemeldeten Datenbank lesbar ist.
  * Der Server setzt das Kennwort eines neuen Benutzers ungeschützt in sein SQL ein. Die App lehnt dort `'` und `\` ab,
    auch beim Einrichten ([ADR 0008](0008-restore.md)).
* **Löschen über die MariaDB-Verbindung** (`schemadienst.cjs`), nicht über `/api/schema/root/destroy/{schema}`: Der Server
  könnte eine andere Datenbank mit einem gleichnamigen Schema nutzen.
  * Genau ein Schema je Vorgang; der Hauptprozess verlangt den eingetippten Namen. Systemschemas sind gesperrt.
  * Voreingestellt ist eine Sicherung davor (SQL-Dump, `sicherheitssicherung`). Misslingt sie oder wird sie abgebrochen, wird
    nicht gelöscht.
  * **Sicherungsdateien fasst der Vorgang nicht an.** Das Schema erscheint danach unter „Gelöschtes Schema …“.
  * Danach entfernt die App den Eintrag mit `POST /api/privileged/config/schema/{schema}/remove` aus der Serverkonfiguration, aber nur, wenn
    der Server das Schema vorher kannte und jetzt nicht mehr findet. Misslingt das, gibt es einen Hinweis.
  * Der Datenbankbenutzer und seine Rechte auf den Schemanamen bleiben, weil er auch andere Schemas verwalten kann.

* **Geprüft** mit SVWS-Server 1.5.1 und MariaDB 11.4 in Wegwerf-Containern: alle drei Wege des Anlegens (auch ZIP), Löschen mit Sicherung, Entfernen aus
  der Konfiguration, Wiederherstellen und erneutes Einrichten.

## Alternativen

* Löschen mehrerer Schemas auf einmal → zu leicht zu viel gelöscht
* Leeres Schema mit `CREATE DATABASE` anlegen → kein SVWS-Schema, für den Server unbrauchbar

# ADR 0012: Ablage je Schema, Metadaten und Verwaltung der Sicherungen

## Status

Accepted

## Kontext

Bisher lagen alle Sicherungen lose im Sicherungsordner ([ADR 0005](0005-ablage-und-dateien.md)). Wer viele Schemas
sichert, verliert dort schnell den Überblick, und aus dem Dateinamen allein sind weder die Revision noch der Urheber
der Sicherung ersichtlich. Für den Restore und die Pflege der Sicherungen braucht es diese Angaben.

## Entscheidung

* **Ein Ordner je Schema:** `<Sicherungsordner>/<Schema>/<Schema>_<JJJJ-MM-TT>_<HHMMSS>.<Endung>`. Der Ordner wird bei
  der ersten Sicherung angelegt (Rechte 0700), der Name ist der geprüfte Schemaname. Bleibt eine fehlgeschlagene
  Sicherung ohne Datei zurück, wird der leere Ordner wieder entfernt.
* **Metadaten je Sicherung** in der Nachbardatei `<Sicherung>.meta.json` (Rechte 0600, über eine Teildatei
  geschrieben): `version`, `schema`, `zeitpunkt` (ISO), `format` (`sql`, `sql.gz`, `sqlite`, `zip`), `art`
  (`sicherung` oder `sicherheitssicherung`), `revision` (Revision des SVWS-Schemas, falls bekannt), `benutzer`
  (Datenbankbenutzer, mit dem gesichert wurde), `datenbank` (`host:port`), `server` (SVWS-Server bei SQLite),
  `bytes`, `sha256`, `app` (Version dieser App). **Nie Zugangsdaten.** Gelesene Metadaten werden geprüft und
  bereinigt (Typen, Längen, Schemaname gegen das Namensmuster).
* **Revision:** Sie stammt aus der Liste der SVWS-Schemas des SVWS-Servers ([ADR 0006](0006-sqlite-backup-ueber-svws-api.md)).
  Vor einer Sicherung wird sie kurz (5 s) neu abgefragt; ohne Serveradresse oder bei einem Fehler steht `null`.
* **Metadaten sind Zusatz, keine Voraussetzung:** Schlägt das Schreiben fehl, bleibt die Sicherung gültig und das
  Ergebnis trägt eine Warnung. Fehlen sie (ältere oder fremde Sicherungen), wird die Sicherung trotzdem aufgelistet
  und kann wiederhergestellt werden.
* **Ältere lose Dateien** im Sicherungsordner werden weiter aufgelistet, aber nicht verschoben.
* **Prüfsumme beim Restore:** Gibt es Metadaten mit `sha256`, wird die Datei vor dem Einspielen dagegen geprüft; eine
  Abweichung (verändert oder beschädigt) verhindert das Einspielen.
* **Sicherheitssicherungen** vor dem Ersetzen eines Schemas ([ADR 0008](0008-restore.md)) liegen im selben Schemaordner,
  mit `art: sicherheitssicherung`.
* **Verwaltung** („Sicherungen verwalten …“ im Aktionsbereich): Liste aller Sicherungen (neueste zuerst) mit Zeitpunkt,
  Schema, Revision, Benutzer, Format und Größe, Filter nach Schema, Wiederherstellen, im Ordner anzeigen und Löschen
  mit Bestätigung. Löschen entfernt Datei und Metadaten und nur Dateien, die der Hauptprozess selbst aufgelistet hat und
  die direkt im Sicherungsordner oder in einem Schemaordner darin liegen.
* Der Restore listet dieselben Sicherungen (mit denselben Angaben) und kann auch aus der Verwaltung heraus geöffnet
  werden.

## Begründung

* Ein Ordner je Schema hält Sicherungen zusammen, die zusammengehören, und macht das Aufräumen von Hand einfach.
* Eine Nachbardatei ändert das Format der Sicherung nicht (SQL, SQLite und ZIP bleiben unverändert einspielbar, auch
  ohne diese App) und lässt sich mit jedem Editor lesen.
* Die Prüfsumme macht Beschädigungen vor dem Einspielen sichtbar statt mittendrin.

## Alternativen

* **Metadaten im Dateinamen:** verworfen, zu lang und für Benutzernamen ungeeignet.
* **Zentrale Index-Datei oder Datenbank:** verworfen, sie kann von den Dateien abweichen (von Hand verschoben, gelöscht).
* **Metadaten in die SQL-Datei als Kommentar:** verworfen, SQLite und ZIP lassen das nicht zu, und gzip-Dateien müssten
  neu gepackt werden.

## Konsequenzen

* Wird eine Sicherung von Hand verschoben oder kopiert, sollte die `.meta.json` mitgehen; sonst gilt sie als „ohne
  Metadaten“.
* Die Revision ist die zum Zeitpunkt der Abfrage laut SVWS-Server; für reine SQL-Dumps ohne erreichbaren Server fehlt
  sie.
* Aufbewahrungsregeln (automatisches Löschen alter Sicherungen) gibt es noch nicht.

## Offene Punkte

* Aufbewahrung (z. B. die letzten *n* Sicherungen je Schema behalten).
* Optionales Verschieben älterer loser Dateien in Schemaordner.

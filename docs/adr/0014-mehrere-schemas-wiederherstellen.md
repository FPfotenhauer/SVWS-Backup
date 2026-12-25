# ADR 0014: Mehrere Schemas wiederherstellen

## Status

Accepted. Gegen SVWS-Server 1.5.1 und MariaDB 11.4 (Testcontainer) geprüft: ein SQLite-Schema und ein SQL-Schema ersetzt,
Marker-Tabelle verschwunden, Datenbankbenutzer der Schemas melden sich mit dem alten Kennwort weiter an.

## Kontext

Bei mehreren gewählten Schemas gibt es keine einzelne Quelldatei mehr: Jedes Schema muss aus seinem eigenen Ordner
([ADR 0012](0012-ablage-je-schema-und-metadaten.md)) zurückgespielt werden. Entscheidend ist, welcher Stand zurückkommt.
Der Root-Import für SQLite ([ADR 0008](0008-restore.md)) verlangt dagegen Name und Kennwort des Schema-Administrators, die
bei mehreren Schemas verschieden sein können.

## Entscheidung

* **Eigener Dialog** (`MehrfachRestoreDialog.vue`, Store `mehrfachRestore.ts`) bei mehr als einem gewählten Schema. Bei null oder
  einem Schema bleibt der bisherige Dialog.
* **Ziel ist immer das vorhandene Schema** (ersetzen). Neue Schemas legt der Weg für ein einzelnes Schema an.
* **Stand:** „jeweils die neueste Sicherung“ oder „Stand zu einem Zeitpunkt“ (Ortszeit): je Schema die letzte Sicherung, die nicht
  nach dem Zeitpunkt entstanden ist (`utils/stand.ts`). Der Zeitpunkt der Sicherung stammt aus den Metadaten, sonst aus der
  Änderungszeit der Datei. Je Schema lässt sich die Sicherung von Hand tauschen.
* **Prüfung vor dem Start**, wie beim einzelnen Wiederherstellen (`restore:pruefen`: Vollständigkeit, Prüfsumme, Revision). Schemas ohne
  passende oder mit unbrauchbarer Sicherung werden **übersprungen** und bleiben unverändert; der Dialog sagt das mit Grund.
  Eine SQLite-Sicherung, die neuer ist als der SVWS-Server, ist gesperrt.
* **Bestätigung** durch Eintippen der **Anzahl** der Schemas, die ersetzt werden (nicht der Namen). Die
  Sicherheitssicherung je Schema ist standardmäßig an.
* **Ablauf:** nacheinander, über dieselbe Schnittstelle wie das einzelne Wiederherstellen (`restore:starten`, Art `ersetzen`). Ein
  Fehler stoppt die übrigen nicht; ein Abbruch schon, die nicht begonnenen bleiben unverändert. Jedes Schema erscheint als eigene
  Meldung in der Statusliste. Bei vollständigem Erfolg schließt der Dialog, sonst bleibt die Ergebnisliste stehen. Während des Laufs
  sind Abmelden, Sichern und Einstellungen gesperrt (wie bisher).
* **Revision:** Der Stand der Revision wird je Schema ermittelt, aber nicht abgefragt: Anheben und Einrichten bietet die
  Statusmeldung danach einzeln an (die Rückfragen sind nur eine nach der anderen möglich).
* **SQLite ohne Zugangsdaten des Schemas:** Wird ein vorhandenes Schema ohne `schemaBenutzer` ersetzt, nutzt der Hauptprozess
  `POST /api/schema/import/{schema}/sqlite` (Anmeldung mit dem MariaDB-Benutzer, nur der Teil `database`). Der Server leert das
  Schema und spielt die Sicherung hinein; Schema und Datenbankbenutzer bleiben bestehen, es wird kein Kennwort gebraucht und
  keines geändert. Mit Zugangsdaten und beim Anlegen eines neuen Schemas gilt weiter der Root-Endpunkt.
* **Bestätigung im Hauptprozess:** Dieser prüft weiter, dass die Bestätigung der Schemaname ist. Der Dialog übergibt ihn je Schema; die
  Anzahl-Bestätigung gilt für den ganzen Lauf in der Oberfläche.

## Alternativen

* Ein gemeinsames Kennwort für alle SQLite-Schemas abfragen → fehleranfällig, Schemas haben oft verschiedene Administratoren
* Altes Kennwort-Hash per MariaDB zurücksetzen → verändert Datenbankbenutzer, riskant bei Abbruch; mit dem Endpunkt für vorhandene
  Schemas unnötig

## Konsequenzen

* Der Endpunkt für vorhandene Schemas existiert in den geprüften Versionen (1.5.1); bei einem Server ohne ihn meldet die App den 404
  des Servers.
* Das Zurückspielen mehrerer großer Schemas dauert entsprechend lange; die Reihenfolge ist die der Liste.

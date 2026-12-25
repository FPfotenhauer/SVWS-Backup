---
title: Schemas anlegen und löschen
layout: page
---

# Schemas anlegen und löschen

## Neues Schema anlegen

**Anlegen …** (Kachel *Neues Schema anlegen*) bietet drei Wege:

| Weg | Was Sie angeben | Ergebnis |
|---|---|---|
| **Leeres Schema mit Schulnummer initialisieren** | Schulnummer (sechs Ziffern) | Schema in der aktuellen Revision. Name und Anschrift der Schule kommen aus dem Schulverzeichnis des SVWS-Servers. |
| **SQLite-Backup einlesen** | Datei `.sqlite`, `.sqlite3`, `.db` oder `.zip` | Der SVWS-Server spielt die Daten ein und hebt sie immer auf seine aktuelle Revision an. |
| **MariaDB-Dump einlesen** | Datei `.sql`, `.sql.gz` oder `.zip` | Das Schema behält seine Revision. Ist sie älter als die des Servers, **fragt das Programm**, ob es angehoben werden soll. |

Mit **Auswählen …** suchen Sie die Datei aus; der Pfad steht danach im Feld. Das Programm prüft sie sofort und zeigt ihre Revision.
Ein ZIP-Archiv darf nur **eine** Sicherung enthalten und nicht mit einem Kennwort geschützt sein.

Außerdem geben Sie bei jedem Weg an:

- **Name des Schemas:** Buchstaben, Ziffern, `_`, `$` und `-`. Der Name darf noch nicht vergeben sein.
- **Datenbankbenutzer und Kennwort:** Damit greift der Server auf das Schema zu (nicht `root`). Gibt es den Benutzer schon,
  geben Sie sein bisheriges Kennwort an, sonst wird er neu angelegt. Das Kennwort eines neuen Benutzers darf weder `'` noch `\` enthalten.

Danach steht das Schema auch in der Konfiguration des SVWS-Servers. Bricht das Einlesen ab, können Sie das unvollständige Schema
direkt im Dialog wieder löschen.

Voraussetzungen: Die Adresse des SVWS-Servers ist eingestellt, er nutzt dieselbe Datenbank, und Sie sind mit
MariaDB-Administratorrechten (root) angemeldet. Für MariaDB-Dumps wird außerdem der Client `mariadb` gebraucht.

## Schema löschen

1. Wählen Sie links **genau ein** Schema aus und klicken Sie auf **Löschen …** (Kachel *Schema löschen*).
2. Lassen Sie **Vorher eine Sicherung des aktuellen Stands anlegen** aktiv. Misslingt die Sicherung, wird nicht gelöscht.
3. Tippen Sie zur Bestätigung den **Namen des Schemas** ein und klicken Sie auf **Endgültig löschen**.

**Alle Sicherungen bleiben erhalten.** Über [Gelöschtes Schema …](wiederherstellen.md) holen Sie das Schema daraus zurück.

> Ohne Sicherung sind die Daten nach dem Löschen endgültig verloren.

Steht das Schema in der Konfiguration des SVWS-Servers, entfernt das Programm den Eintrag. Geht das nicht, steht ein Hinweis
im Bereich **Status**. Den Datenbankbenutzer des Schemas löscht das Programm nicht.

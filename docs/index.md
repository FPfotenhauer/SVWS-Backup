---
title: Start
layout: page
---

# SVWS Backup – Benutzerhandbuch

**SVWS Backup** ist ein kleines Programm für den Desktop. Damit sichern und
stellen Sie die Datenbank-Schemas Ihres SVWS-Servers wieder her. Dafür gibt es zwei Wege:

| Weg | Was entsteht | Wofür |
|---|---|---|
| **SQL-Dump** (MariaDB) | `.sql` oder `.sql.gz` | Vollständige Sicherung direkt aus der MariaDB |
| **SQLite-Backup** (SVWS-Server) | `.sqlite` oder `.zip` | Sicherung über die Schnittstelle des SVWS-Servers |

Beide Arten lassen sich mit dem Programm auch wieder **einspielen**.

## Inhalt

1. [Installation und Voraussetzungen](installation.md)
2. [Anmelden](anmelden.md)
3. [Sichern](sichern.md)
4. [Wiederherstellen](wiederherstellen.md)
5. [Sicherungen verwalten](verwalten.md)
6. [Schemas anlegen und löschen](schemas.md)
7. [Einstellungen](einstellungen.md)
8. [Hilfe bei Problemen](hilfe.md)

## Auf einen Blick

1. Zahnrad öffnen und einen **Sicherungsordner** wählen (einmalig).
2. Mit dem MariaDB-Benutzer **anmelden**.
3. Schemas links **ankreuzen**, rechts die Aktion wählen: *SQL-Dump* oder *SQLite-Backup*.
4. Zum Zurückspielen: **Wiederherstellen …**, Sicherung wählen, Ziel festlegen.

> **Wichtig:** Prüfen Sie Sicherungen regelmäßig, indem Sie eine davon in ein
> *neues* Schema zurückspielen. Eine Sicherung, die nie getestet wurde, ist nur eine Hoffnung.

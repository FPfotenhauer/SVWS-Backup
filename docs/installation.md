---
title: Installation
layout: page
---

# Installation und Voraussetzungen

## Voraussetzungen

- **MariaDB-Client-Programme** `mariadb-dump` und `mariadb` müssen auf dem Rechner
  installiert sein. Das Programm sucht sie im `PATH` und an den üblichen Orten.
  Sie werden *nicht* mitgeliefert. Unter Einstellungen sehen Sie, ob sie gefunden wurden.
- **Zugang zur MariaDB** des SVWS-Servers (Host, Port, Benutzer, Kennwort).
  Für Sicherungen aller Schemas und für das Anlegen oder Ersetzen von Schemas
  braucht der Benutzer entsprechende Rechte, in der Praxis meist der Datenbank-Administrator (`root`).
- **Adresse des SVWS-Servers**, falls Sie SQLite-Backups nutzen (siehe [Einstellungen](einstellungen.md)).
- Genügend **Speicherplatz** im Sicherungsordner.

## Programm starten

- **Windows:** den Installer (`SVWS-Backup-Setup-<Version>.exe`) ausführen und das Programm aus dem Startmenü öffnen.
- **Linux:** die Datei `SVWS-Backup-<Version>.AppImage` ausführbar machen und starten.

  ```bash
  chmod +x SVWS-Backup-*.AppImage
  ./SVWS-Backup-*.AppImage
  ```

Zum Selbstbauen aus dem Quelltext siehe die [README](https://github.com/FPfotenhauer/SVWS-Backup#readme).

## Erster Start

Öffnen Sie über das **Zahnrad** oben rechts die Einstellungen und wählen Sie unter
**Sicherungsordner** einen Ordner. Ohne ihn kann nichts gespeichert oder wiederhergestellt werden.
Wählen Sie einen Ordner, der selbst regelmäßig gesichert wird, am besten nicht auf dem Server, den Sie sichern.

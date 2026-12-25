---
title: Installation
layout: page
---

# Installation und Voraussetzungen

## Voraussetzungen

- **MariaDB-Client-Programme** `mariadb-dump` und `mariadb` müssen auf dem Rechner
  installiert sein. Sie werden *nicht* mitgeliefert. Das Programm findet sie unter Windows in dieser Reihenfolge:
  1. im `PATH`,
  2. in der MariaDB, die der Installer des SVWS-Servers mitbringt (`<Programmverzeichnis des SVWS-Servers>\db\mariadb\bin`,
     meist `C:\Program Files\SVWS-Server\db\mariadb\bin`; das Verzeichnis liest es aus der Registry),
  3. in einer offiziellen MariaDB-Installation (`C:\Program Files\MariaDB <Version>\bin`).

  Auf einem Rechner mit SVWS-Server brauchen Sie also nichts nachzuinstallieren. Sonst installieren Sie das offizielle
  MariaDB-Paket nur mit den Client-Programmen. Unter Einstellungen sehen Sie, ob die Programme gefunden wurden.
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

### Symbol in der Taskleiste (Linux)

Ein AppImage bringt kein Startmenü-Symbol mit. Unter Ubuntu (Wayland) zeigt die Taskleiste das Programmsymbol nur, wenn es einen
Starter gibt, dessen Dateiname **`svws-backup.desktop`** lautet. Am einfachsten legen Sie ihn selbst an (Pfade anpassen):

```bash
mkdir -p ~/Anwendungen ~/.local/share/applications ~/.local/share/icons
mv SVWS-Backup-*.AppImage ~/Anwendungen/SVWS-Backup.AppImage
# Symbol aus dem AppImage holen
cd ~/Anwendungen && ./SVWS-Backup.AppImage --appimage-extract 'usr/share/icons/hicolor/256x256/apps/svws-backup.png'
mv squashfs-root/usr/share/icons/hicolor/256x256/apps/svws-backup.png ~/.local/share/icons/ && rm -r squashfs-root

cat > ~/.local/share/applications/svws-backup.desktop <<DESKTOP
[Desktop Entry]
Type=Application
Name=SVWS Backup
Exec=$HOME/Anwendungen/SVWS-Backup.AppImage --no-sandbox
Icon=$HOME/.local/share/icons/svws-backup.png
StartupWMClass=svws-backup
Categories=Utility;
Terminal=false
DESKTOP
```

Danach erscheint „SVWS Backup“ in der Anwendungsübersicht; ein Rechtsklick darauf bietet **Zu Favoriten hinzufügen**. Alternativ
richten Programme wie *AppImageLauncher* oder *Gear Lever* den Starter automatisch ein. Dateiname und `StartupWMClass` müssen zum
Programm passen: Ab der Version, die `desktopName` setzt, ist es `svws-backup`; ältere Versionen melden sich als `SVWS Backup`.

Zum Selbstbauen aus dem Quelltext siehe die [README](https://github.com/FPfotenhauer/SVWS-Backup#readme).

## Erster Start

Öffnen Sie über das **Zahnrad** oben rechts die Einstellungen und wählen Sie unter
**Sicherungsordner** einen Ordner. Ohne ihn kann nichts gespeichert oder wiederhergestellt werden.
Wählen Sie einen Ordner, der selbst regelmäßig gesichert wird, am besten nicht auf dem Server, den Sie sichern.

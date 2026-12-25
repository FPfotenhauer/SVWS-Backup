---
title: Einstellungen
layout: page
---

# Einstellungen

Öffnen Sie sie über das **Zahnrad** oben rechts. Änderungen werden **sofort gespeichert**,
einen Speichern-Knopf gibt es nicht. Die Einstellungen liegen in einer Datei im Benutzerprofil, ohne Kennwörter.

## Sicherungsordner

Mit **Ordner wählen …** legen Sie fest, wo alle Sicherungen liegen. Jedes Schema bekommt darin einen eigenen Unterordner.

## Verschlüsselung der MariaDB-Verbindung (TLS)

Gilt für Anmeldung, Dump und Wiederherstellen.

| Option | Verhalten |
|---|---|
| **Automatisch** | Lokal (`localhost`) ohne TLS, alle anderen Hosts mit TLS und Zertifikatsprüfung |
| **Immer mit TLS** | Auch auf `localhost` verschlüsselt |
| **Nie TLS** | Unverschlüsselt. Nur in vertrauenswürdigen Netzen nutzen |

**Selbst signiertes Zertifikat der Datenbank akzeptieren**: nur setzen, wenn Ihre MariaDB ein
selbst erzeugtes Zertifikat nutzt und Sie dem Server vertrauen. Sonst bleibt die Prüfung streng.

## SVWS-Server (SQLite-Sicherung)

Tragen Sie die Adresse des SVWS-Servers ein, z. B. `https://svws.meineschule.de:8443`.
Sie wird beim Verlassen des Feldes gespeichert. Nur `https://` oder `http://` sind erlaubt.

**Selbst signiertes Zertifikat dieses Servers akzeptieren**: nötig bei Servern mit eigenem
Zertifikat (z. B. bei Testsystemen). Die Freigabe gilt nur für **genau diese Adresse**. Ändern Sie die Adresse, müssen Sie neu freigeben.

## MariaDB-Programme

Zeigt, wo `mariadb-dump` und `mariadb` gefunden wurden. Fehlen sie, installieren Sie den MariaDB-Client
und starten das Programm neu. Siehe [Installation](installation.md).

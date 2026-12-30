---
title: Einstellungen
layout: page
---

# Einstellungen

Öffnen Sie sie über das **Zahnrad** oben rechts. Änderungen werden **sofort gespeichert**,
einen Speichern-Knopf gibt es nicht. Die Einstellungen liegen in einer Datei im Benutzerprofil, ohne Kennwörter.

## Sicherungsordner

Mit **Ordner wählen …** legen Sie fest, wo alle Sicherungen liegen. Jedes Schema bekommt darin einen eigenen Unterordner.

## MariaDB

**Adresse** und **Port** der Datenbank, z. B. `db.meineschule.de` und `3306`. Sie werden beim Verlassen des Feldes
gespeichert und füllen die Anmeldemaske vor. Eine eingefügte URL wie `mariadb://db.meineschule.de:3307` wird in
Adresse und Port zerlegt. Benutzer und Kennwort gehören nicht hierher. Sind Sie schon angemeldet, gilt eine Änderung
ab der nächsten Anmeldung. Nach einer erfolgreichen Anmeldung mit einem anderen Server steht dieser auch hier.

### Verschlüsselung (TLS)

Gilt für Anmeldung, Dump und Wiederherstellen.

| Option | Verhalten |
|---|---|
| **Automatisch** | Lokal (`localhost`) ohne TLS, alle anderen Hosts mit TLS und Zertifikatsprüfung |
| **Immer mit TLS** | Auch auf `localhost` verschlüsselt |
| **Nie TLS** | Unverschlüsselt. Nur in vertrauenswürdigen Netzen nutzen |

**Selbst signiertes Zertifikat der Datenbank akzeptieren**: nur setzen, wenn Ihre MariaDB ein
selbst erzeugtes Zertifikat nutzt und Sie dem Server vertrauen. Sonst bleibt die Prüfung streng.

## SVWS-Server

Tragen Sie die Adresse des SVWS-Servers ein, z. B. `https://svws.meineschule.de:8443`.
Sie wird beim Verlassen des Feldes gespeichert. Nur `https://` oder `http://` sind erlaubt.

**Selbst signiertes Zertifikat dieses Servers akzeptieren**: nötig bei Servern mit eigenem
Zertifikat (z. B. bei Testsystemen). Die Freigabe gilt nur für **genau diese Adresse**. Ändern Sie die Adresse, müssen Sie neu freigeben.

## MariaDB-Programme

Zeigt, wo `mariadb-dump` und `mariadb` gefunden wurden. Werden sie nicht gefunden (nicht im `PATH`, nicht an den
üblichen Orten), wählen Sie über **Ordner manuell wählen …** den Ordner `bin` Ihrer MariaDB-Installation. Der Ordner
wird gespeichert und hat Vorrang; **Automatisch suchen** nimmt die Wahl zurück. Fehlt MariaDB ganz, installieren Sie den
MariaDB-Client. Siehe [Installation](installation.md).

## Fenster

Größe und Position des Fensters merkt sich das Programm von selbst. Ist der Bildschirm nicht mehr angeschlossen,
erscheint es an der Standardposition. Unter Linux mit Wayland bestimmt das System die Position, dort wird nur die
Größe wiederhergestellt.

---
title: Anmelden
layout: page
---

# Anmelden

Die Anmeldemaske **Anmeldung an der MariaDB** fragt vier Angaben ab:

| Feld | Bedeutung |
|---|---|
| **Host** | Rechner, auf dem die MariaDB läuft (z. B. `localhost` oder der Servername) |
| **Port** | Port der MariaDB (üblich: `3306`) |
| **Benutzer** | MariaDB-Benutzer mit ausreichenden Rechten |
| **Kennwort** | Kennwort dieses Benutzers |

Host und Port sind aus den [Einstellungen](einstellungen.md) vorbelegt.

Mit **Anmelden** wird die Verbindung aufgebaut und die Schemaliste geladen.

## Die Schemaliste

Links sehen Sie alle Schemas, die der Benutzer sehen darf.

- Mit den **Kontrollkästchen** wählen Sie ein oder mehrere Schemas aus.
- Das Feld **Schema filtern** schränkt die Liste nach Namen ein.
- **Nur SVWS-Schemas** (standardmäßig an) blendet fremde Datenbanken aus. Ob ein Schema zu SVWS gehört,
  meldet der SVWS-Server. Ist er nicht erreichbar oder nicht eingestellt, sehen Sie alle Schemas.
- Die Spalte **Revision** zeigt die Datenbank-Revision des Schemas. Markierungen wie
  *verdorben* oder *deaktiviert* stammen vom SVWS-Server.
- **Aktualisieren** lädt die Liste neu.

Sobald Sie ein Schema auswählen, zeigt eine **Karte über den Aktionen** seine Metadaten: Revision, Tabellen, Größe und
letzte Sicherung. Bei mehreren Schemas fasst sie diese zusammen. Ein **Klick auf die Karte** zeigt die Einzelheiten je Schema.
Als Sicherung zählen Dateien im Sicherungsordner; stammt eine laut Metadaten von einem anderen Datenbankserver, zählt sie nicht.

Rechts erscheinen die **Aktionen** für die ausgewählten Schemas. Die Liste scrollt, das Aktionsfeld bleibt sichtbar.

## Verschlüsselung der Datenbankverbindung

Ob mit TLS verschlüsselt verbunden wird, legen die [Einstellungen](einstellungen.md) fest, nicht die Anmeldemaske.
Standard: lokale Verbindungen ohne, alle anderen mit TLS.

## Datenschutz

Das Kennwort wird nur für diese Sitzung im Programm gehalten. Es wird nirgends
gespeichert und nicht in Dateien oder Protokolle geschrieben. Beim Abmelden oder Beenden wird die Sitzung geschlossen.

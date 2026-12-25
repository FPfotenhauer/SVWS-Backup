---
title: Hilfe bei Problemen
layout: page
---

# Hilfe bei Problemen

| Problem | Ursache und Abhilfe |
|---|---|
| **Programme nicht gefunden** | MariaDB-Client installieren, Programm neu starten. Pfade unter Einstellungen prüfen. |
| **Anmeldung schlägt fehl** | Host, Port, Benutzer und Kennwort prüfen. Läuft die MariaDB, und ist TLS richtig gewählt? |
| **Zertifikatsfehler bei Dump oder Wiederherstellen** | Die Datenbank nutzt ein selbst signiertes Zertifikat. Entweder in den Einstellungen freigeben (wenn Sie dem Server vertrauen) oder das Zertifikat korrekt ausstellen. |
| **SQLite-Backup nicht möglich** | Adresse des SVWS-Servers in den Einstellungen eintragen. Bei eigenem Zertifikat dieses freigeben. |
| **Es werden keine Schemas angezeigt** | *Nur SVWS-Schemas* ausschalten. Der Benutzer sieht vielleicht nur bestimmte Schemas. Auf **Aktualisieren** klicken. |
| **„Prüfsumme weicht ab“** | Die Sicherungsdatei wurde verändert oder beschädigt. Nicht verwenden, eine andere Sicherung wählen. |
| **Dump lässt sich nur unter dem alten Namen einspielen** | Er enthält Verweise auf das Quellschema, siehe [Wiederherstellen](wiederherstellen.md). |
| **SQLite-Import: Schema unvollständig** | Der Vorgang brach nach dem Upload ab. Erneut einspielen oder die Sicherheitssicherung nehmen. |
| **Ein Schema wurde gelöscht** | Kachel *Wiederherstellen*, **Gelöschtes Schema …**, siehe [Wiederherstellen](wiederherstellen.md). |
| **Kein Platz im Sicherungsordner** | Alte Sicherungen löschen oder anderen Ordner wählen. |

## Gut zu wissen

- Das Programm verändert **nie** ein Schema, ohne dass Sie es ausdrücklich bestätigen.
- Kennwörter werden **nicht gespeichert** und stehen in keiner Fehlermeldung.
- Sicherungen sind nur so gut wie ihr Test: **spielen Sie von Zeit zu Zeit eine in ein neues Schema ein.**

## Fehler melden

Fehler und Wünsche bitte als Issue auf
[GitHub](https://github.com/FPfotenhauer/SVWS-Backup/issues) melden. Geben Sie die
Programmversion und die Fehlermeldung an, aber **keine Kennwörter**.

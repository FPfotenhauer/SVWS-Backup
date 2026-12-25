# ADR 0011: Einstellungen und Sicherungsordner

## Status

Accepted

## Kontext

Der Sicherungsordner wurde zunächst im Aktionsbereich beim SQL-Dump gewählt. Er gilt aber auch für den Restore
(Auswahl der Sicherungen) und später für SQLite-Sicherungen. Außerdem braucht die Entwicklung einen
voreingestellten Pfad, ohne bei jedem Start einen Dialog zu bedienen.

## Entscheidung

* **Zahnrad** in der Kopfleiste (`aria-label` „Einstellungen“), auch vor der Anmeldung erreichbar. Es öffnet den
  Einstellungsdialog.
* **Der Sicherungsordner gilt für die gesamte App** und wird nur dort gewählt. Fehlt er, weist der
  Aktionsbereich auf das Zahnrad hin. Während ein Dump oder Restore läuft, ist die Auswahl gesperrt.
* Der Dialog enthält außerdem die **Adresse des SVWS-Servers** für die SQLite-Sicherung
  ([ADR 0006](0006-sqlite-backup-ueber-api.md)) und die Freigabe eines selbst signierten Zertifikats für genau diese
  Adresse. In der Entwicklung kommt die Adresse als Voreinstellung aus `VITE_SVWS_URL`; die Freigabe wird nie
  voreingestellt.
* Der Dialog enthält **Host und Port der MariaDB**. Es gibt nur einen gemerkten Datenbankserver: Er belegt die
  Anmeldemaske vor, und eine erfolgreiche Anmeldung mit anderen Angaben aktualisiert ihn. Eine eingefügte URL wird in Host
  und Port zerlegt; enthält sie Zugangsdaten, wird sie abgelehnt.
* Der Dialog enthält die **TLS-Einstellung der MariaDB-Verbindung** (automatisch / immer / nie, dazu die
  Zertifikatsfreigabe), siehe [ADR 0004](0004-anmeldung-und-zugangsdaten.md).
* Der Dialog zeigt außerdem die gefundenen MariaDB-Programme (`mariadb-dump`, `mariadb`) mit Pfad.
* **Speicherung:** `einstellungen.json` im `userData`-Verzeichnis von Electron: Ordnerpfad, Host, Port und TLS-Einstellung der Datenbank,
  Serveradresse und die Origin der Zertifikatsfreigabe, keine Zugangsdaten. Ein gespeicherter Ordner hat Vorrang vor der Voreinstellung.
* **Fenster:** Größe, Position und „maximiert“ stehen in `fenster.json` daneben (`electron/fenster.cjs`). Eine Position, die
  auf keinem Bildschirm mehr greifbar ist, wird verworfen. Unter Wayland legt der Compositor die Position fest; dort
  wird nur die Größe wiederhergestellt.
* **Voreinstellung der Entwicklungsumgebung:** Ist die App nicht gepackt (`!app.isPackaged`), wird
  `SVWS_BACKUP_PATH` aus der `.env` im Projektverzeichnis gelesen und angelegt. Die Oberfläche weist darauf hin,
  solange diese Voreinstellung gilt. Im ausgelieferten Paket gibt es sie nicht.
* `.env` bleibt in `.gitignore`; `.env.example` dokumentiert die Schlüssel mit allgemeinen Werten.
* Restore-Quellen: nur Dateien, die der Hauptprozess selbst angeboten hat (Auflistung des Sicherungsordners oder
  Dateidialog), siehe [ADR 0008](0008-restore.md).

## Begründung

Ein App-weiter Ordner vermeidet, dass Dump und Restore verschiedene Orte meinen. Die Einstellungen im
Hauptprozess zu halten, entspricht dem Sicherheitsmodell (der Renderer bekommt keinen Dateisystemzugriff).

## Alternativen

* Ordner je Aktion wählen: verworfen, weil der Restore die Sicherungen wiederfinden soll.
* Ordner aus Umgebungsvariablen im Paket: verworfen, Endanwender haben keine `.env`.

## Konsequenzen

* Ohne Sicherungsordner ist der Dump gesperrt, der Restore kann weiter eine Datei über den Dialog wählen.
* Ein Wechsel des Ordners ändert nicht, wo bereits erstellte Sicherungen liegen.

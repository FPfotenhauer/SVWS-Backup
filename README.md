# SVWS-Backup

Kleines Desktop-Werkzeug zur Sicherung und Wiederherstellung von SVWS-Schemas.

- **Phase 1:** MariaDB-Dump eines Schemas erzeugen und wieder einspielen (`mariadb-dump`, `mariadb`)
- **Phase 2:** SQLite-Backup über die API des SVWS-Servers erzeugen und einspielen

Die Entscheidungen stehen in den ADRs unter [docs/adr/](docs/adr/). Kurz: Electron-App mit Vue 3 + TypeScript
und Node-Hauptprozess ([ADR 0002](docs/adr/0002-electron-mit-node-hauptprozess.md)), Design-System der
SVWS-Apps mit PrimeVue/Aura und Emerald ([ADR 0009](docs/adr/0009-design-system.md)); der MariaDB-Client
(`mariadb-dump`, `mariadb`) wird **vorausgesetzt** ([ADR 0003](docs/adr/0003-mariadb-dump-als-kindprozess.md)).

## Entwicklung

Voraussetzungen: Node.js 24, npm, MariaDB-Client (`mariadb-dump`, `mariadb`) im `PATH`.

```bash
npm install
npm run dev            # nur die Oberfläche im Browser (ohne Electron-Funktionen)
npm run electron:dev   # Electron mit Vite-Dev-Server (zweites Terminal: npm run dev)
npm run electron:start # Build + Electron aus dist/
npm run typecheck
npm test
```

## Paket bauen

```bash
npm run electron:build       # AppImage (Linux) bzw. Installer des aktuellen Systems
npm run electron:build:win   # Windows-Installer (NSIS)
```

## Release erstellen

```bash
npm run release              # patch: 0.1.0 → 0.1.1
npm run release minor        # minor: 0.1.0 → 0.2.0
npm run release major        # major: 0.1.0 → 1.0.0
```

Voraussetzungen: alles committet, Branch mit Upstream auf GitHub, `gh auth login` ausgeführt, Build unter Linux.

Der Ablauf erhöht die Version (Commit und Tag), führt die Tests aus, baut AppImage und Windows-Installer nach `release/`, signiert den Installer, pusht Commit und Tag und legt einen Release-**Entwurf** auf GitHub an. Release-Notes eintragen und veröffentlichen geschieht dort von Hand. Schlägt etwas vor dem Push fehl, wird die Versionserhöhung zurückgenommen.

**Signatur:** Steckt ein SafeNet-eToken, wird die PIN nach dem Bauen verdeckt abgefragt und der Installer signiert. Ohne Token entsteht er unsigniert, mit einer Warnung schon am Anfang. Falsche PIN: Das Release bricht ab, nichts wird gepusht. Nötig ist `winsign` aus dem Repository `svws-sign-linux` (im `PATH`, in `~/.local/bin` oder als Nachbarordner; abweichender Pfad über `SVWS_SIGN_SCRIPT`). Bei mehreren Zertifikaten auf dem Token hilft `CERT_SUBJECT`.

Einzelne Schritte: `npm run release:build` (testen, bauen, signieren), `npm run release:sign` (nur signieren), `npm run release:github` (nur den Entwurf anlegen).

## Bedienung

- **Zahnrad** oben rechts: Einstellungen, dort wird der **Sicherungsordner** für die ganze App gewählt.
- Nach der Anmeldung Schemas links auswählen; rechts stehen die Aktionen: SQL-Dump, SQLite-Backup über die API des SVWS-Servers (Adresse in den Einstellungen), Wiederherstellen (SQL-Dump über `mariadb`, SQLite-Sicherung über die API des SVWS-Servers), neues Schema anlegen und Schema löschen ([ADR 0013](docs/adr/0013-schemas-anlegen-und-loeschen.md)). Bei mehreren gewählten Schemas stellt „Wiederherstellen“ jedes aus seinem Ordner zu einem gemeinsamen Stand zurück ([ADR 0014](docs/adr/0014-mehrere-schemas-wiederherstellen.md)).
- Ablage: `<Sicherungsordner>/<Schema>/<Schema>_<Datum>_<Zeit>.<Endung>` mit Metadaten in `….meta.json` (Zeitstempel, Revision, Benutzer, Prüfsumme); „Sicherungen verwalten …“ zeigt, stellt wieder her, löscht und räumt bis zu einem Datum auf ([ADR 0012](docs/adr/0012-ablage-je-schema-und-metadaten.md), [ADR 0015](docs/adr/0015-sicherungen-verwalten-und-aufraeumen.md)).
- **Entwicklung:** `SVWS_BACKUP_PATH` in der `.env` setzt den Sicherungsordner vor (Vorlage: `.env.example`);
  ein in den Einstellungen gewählter Ordner hat Vorrang ([ADR 0011](docs/adr/0011-einstellungen-und-sicherungsordner.md)).

## Aufbau

| Pfad | Inhalt |
|---|---|
| `electron/` | Hauptprozess (`main.cjs`), Preload-Brücke (`preload.cjs`), Programmsuche (`werkzeuge.cjs`) |
| `src/` | Oberfläche (Vue 3, Pinia, PrimeVue); Brücke zum Hauptprozess typisiert in `src/types/bridge.ts`; Design in `src/styles/theme.css` |
| `build/` | Icon (`icon.svg` → `icon.png`, 256×256) |
| `docs/adr/` | Architekturentscheidungen |

Zugangsdaten gehören nie in den Renderer-Prozess oder ins Repository ([ADR 0004](docs/adr/0004-anmeldung-und-zugangsdaten.md)).
`.env` ist in `.gitignore` eingetragen.

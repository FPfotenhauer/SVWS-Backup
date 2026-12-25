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

## Bedienung

- **Zahnrad** oben rechts: Einstellungen, dort wird der **Sicherungsordner** für die ganze App gewählt.
- Nach der Anmeldung Schemas links auswählen; rechts stehen die Aktionen: SQL-Dump, SQLite-Backup über die API des SVWS-Servers (Adresse in den Einstellungen), Wiederherstellen (SQL-Dump über `mariadb`, SQLite-Sicherung über die API des SVWS-Servers), neues Schema anlegen und Schema löschen ([ADR 0013](docs/adr/0013-schemas-anlegen-und-loeschen.md)).
- Ablage: `<Sicherungsordner>/<Schema>/<Schema>_<Datum>_<Zeit>.<Endung>` mit Metadaten in `….meta.json` (Zeitstempel, Revision, Benutzer, Prüfsumme); „Sicherungen verwalten …“ zeigt, stellt wieder her und löscht ([ADR 0012](docs/adr/0012-ablage-je-schema-und-metadaten.md)).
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

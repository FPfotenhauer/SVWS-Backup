import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { STANDARD, MINDEST, pruefeZustand, erzeugeFensterzustand } = require('./fenster.cjs');

const LINKS = { x: 0, y: 0, width: 1920, height: 1040 };
const RECHTS = { x: 1920, y: 0, width: 2560, height: 1400 };

describe('pruefeZustand', () => {
  it('nimmt ohne brauchbare Werte die Standardgröße', () => {
    for (const roh of [null, 'x', {}, { width: 'a', height: 3 }]) {
      expect(pruefeZustand(roh, [LINKS])).toEqual({ grenzen: STANDARD, maximiert: false });
    }
  });

  it('übernimmt Größe, Position und Maximierung, auch auf dem zweiten Bildschirm', () => {
    const z = { x: 2000, y: 50, width: 1300, height: 900 };
    expect(pruefeZustand({ ...z, maximiert: true }, [LINKS, RECHTS])).toEqual({ grenzen: z, maximiert: true });
  });

  it('verwirft eine Position, die auf keinem Bildschirm mehr liegt, behält aber die Größe', () => {
    const erwartet = { grenzen: { width: 1300, height: 900 }, maximiert: false };
    expect(pruefeZustand({ x: 2000, y: 50, width: 1300, height: 900 }, [LINKS])).toEqual(erwartet);
    expect(pruefeZustand({ x: 100, y: -300, width: 1300, height: 900 }, [LINKS])).toEqual(erwartet);
    expect(pruefeZustand({ x: 100, y: 1035, width: 1300, height: 900 }, [LINKS])).toEqual(erwartet);
  });

  it('begrenzt die Größe auf Mindestgröße und Bildschirm', () => {
    expect(pruefeZustand({ width: 10, height: 10 }, [LINKS]).grenzen).toEqual(MINDEST);
    expect(pruefeZustand({ width: 9999, height: 9999 }, [LINKS]).grenzen).toEqual({ width: 1920, height: 1040 });
  });
});

describe('erzeugeFensterzustand', () => {
  let ordner: string;
  beforeEach(() => (ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'svws-backup-test-fenster-'))));
  afterEach(() => fs.rmSync(ordner, { recursive: true, force: true }));

  it('speichert beim Schließen und lädt beim nächsten Start', () => {
    const datei = path.join(ordner, 'unter', 'fenster.json');
    const grenzen = { x: 30, y: 40, width: 1200, height: 800 };
    const fenster = Object.assign(new EventEmitter(), {
      getNormalBounds: () => grenzen,
      isMaximized: () => true,
      isDestroyed: () => false,
    });
    erzeugeFensterzustand(datei).beobachten(fenster);
    fenster.emit('close');
    expect(erzeugeFensterzustand(datei).laden([LINKS])).toEqual({ grenzen, maximiert: true });
  });

  it('übersteht eine kaputte Datei', () => {
    const datei = path.join(ordner, 'fenster.json');
    fs.writeFileSync(datei, '{kaputt');
    expect(erzeugeFensterzustand(datei).laden([LINKS]).grenzen).toEqual(STANDARD);
  });
});

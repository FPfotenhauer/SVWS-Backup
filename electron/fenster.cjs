'use strict';

const fs = require('node:fs');
const path = require('node:path');

/** Größe beim ersten Start und kleinste sinnvolle Größe. */
const STANDARD = { width: 1100, height: 760 };
const MINDEST = { width: 860, height: 560 };

/** So viel der oberen Fensterkante muss sichtbar sein, damit sich das Fenster noch greifen lässt. */
const GREIFBAR = { breite: 120, hoehe: 40 };

const SPEICHER_VERZOEGERUNG_MS = 500;

const istZahl = (wert) => typeof wert === 'number' && Number.isFinite(wert);
const begrenze = (wert, min, max) => Math.round(Math.max(min, Math.min(wert, max)));

/** `true`, wenn die obere Fensterkante in einem der Arbeitsbereiche greifbar ist. */
function istGreifbar(rechteck, arbeitsbereiche) {
  return arbeitsbereiche.some((b) => {
    const breite = Math.min(rechteck.x + rechteck.width, b.x + b.width) - Math.max(rechteck.x, b.x);
    return breite >= GREIFBAR.breite && rechteck.y >= b.y && rechteck.y <= b.y + b.height - GREIFBAR.hoehe;
  });
}

/**
 * Macht aus dem gespeicherten Zustand gültige Fensteroptionen. Liegt die Position auf keinem angeschlossenen
 * Bildschirm mehr (z. B. abgezogener Monitor), entfällt sie, und das Fenster erscheint an der Standardposition.
 *
 * @param {unknown} roh Inhalt der gespeicherten Datei
 * @param {{x: number, y: number, width: number, height: number}[]} arbeitsbereiche Bildschirme, der primäre zuerst
 */
function pruefeZustand(roh, arbeitsbereiche) {
  const z = roh !== null && typeof roh === 'object' ? roh : {};
  const maximiert = z.maximiert === true;
  if (!istZahl(z.width) || !istZahl(z.height)) return { grenzen: { ...STANDARD }, maximiert };
  const maxBreite = Math.max(MINDEST.width, ...arbeitsbereiche.map((b) => b.width));
  const maxHoehe = Math.max(MINDEST.height, ...arbeitsbereiche.map((b) => b.height));
  const groesse = { width: begrenze(z.width, MINDEST.width, maxBreite), height: begrenze(z.height, MINDEST.height, maxHoehe) };
  if (!istZahl(z.x) || !istZahl(z.y)) return { grenzen: groesse, maximiert };
  const grenzen = { x: Math.round(z.x), y: Math.round(z.y), ...groesse };
  return { grenzen: istGreifbar(grenzen, arbeitsbereiche) ? grenzen : groesse, maximiert };
}

/**
 * Merkt sich Größe, Position und „maximiert“ des Fensters in einer JSON-Datei im Benutzerverzeichnis.
 *
 * @param {string} datei Pfad der JSON-Datei
 */
function erzeugeFensterzustand(datei) {
  function laden(arbeitsbereiche) {
    let roh = null;
    try {
      roh = JSON.parse(fs.readFileSync(datei, 'utf8'));
    } catch {
      // Erster Start oder unlesbare Datei: Standardgröße.
    }
    return pruefeZustand(roh, arbeitsbereiche);
  }

  function speichern(fenster) {
    try {
      // `getNormalBounds` liefert auch bei maximiertem Fenster die Größe davor.
      const { x, y, width, height } = fenster.getNormalBounds();
      fs.mkdirSync(path.dirname(datei), { recursive: true });
      fs.writeFileSync(datei, JSON.stringify({ x, y, width, height, maximiert: fenster.isMaximized() }, null, 2));
    } catch {
      // Ein nicht gemerktes Fenster darf weder die Arbeit noch das Beenden stören.
    }
  }

  /** Speichert nach Änderungen (gebündelt) und beim Schließen. */
  function beobachten(fenster) {
    let warten = null;
    const geaendert = () => {
      clearTimeout(warten);
      warten = setTimeout(() => {
        if (!fenster.isDestroyed()) speichern(fenster);
      }, SPEICHER_VERZOEGERUNG_MS);
    };
    for (const ereignis of ['resize', 'move', 'maximize', 'unmaximize']) fenster.on(ereignis, geaendert);
    fenster.on('close', () => {
      clearTimeout(warten);
      speichern(fenster);
    });
  }

  return { laden, beobachten };
}

module.exports = { STANDARD, MINDEST, pruefeZustand, erzeugeFensterzustand };

import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vite = spawn(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js')], {
  cwd: root,
  stdio: 'inherit',
});

let electron = null;
let beendet = false;

async function warteAufVite(timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (vite.exitCode !== null) throw new Error(`Der Vite-Server wurde beendet (Code ${vite.exitCode}).`);
    try {
      const antwort = await fetch('http://localhost:1420/');
      if (antwort.ok) return;
    } catch {
      // Der Server startet noch.
    }
    await delay(200);
  }
  throw new Error('Der Vite-Server ist nicht innerhalb von 30 Sekunden erreichbar.');
}

function beenden(signal = undefined) {
  if (beendet) return;
  beendet = true;
  if (electron && electron.exitCode === null) electron.kill(signal);
  if (vite.exitCode === null) vite.kill(signal);
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => beenden(signal));
}

vite.on('exit', (code) => {
  if (!beendet && electron === null) {
    process.exitCode = code ?? 1;
  }
});

try {
  await warteAufVite();
  electron = spawn(process.execPath, [
    path.join(root, 'node_modules/electron/cli.js'),
    '.',
    '--no-sandbox',
    '--ozone-platform=x11',
  ], {
    cwd: root,
    env: { ...process.env, SVWS_BACKUP_DEV: '1' },
    stdio: 'inherit',
  });

  electron.on('exit', (code) => {
    beendet = true;
    if (vite.exitCode === null) vite.kill();
    process.exitCode = code ?? 0;
  });
} catch (fehler) {
  console.error(fehler instanceof Error ? fehler.message : String(fehler));
  beenden();
  process.exitCode = 1;
}

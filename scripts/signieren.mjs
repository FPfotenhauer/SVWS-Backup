// Signiert den Windows-Installer, wenn ein SafeNet-eToken eingesteckt ist (ADR 0007).
//
// Das Signieren selbst übernimmt `winsign` aus dem Repository svws-sign-linux (jsign, Zeitstempel, Prüfung der Signatur).
// Gesucht wird es in SVWS_SIGN_SCRIPT, im PATH, in ~/.local/bin und im Nachbarordner ../svws-sign-linux.
// Die PIN fragt winsign verdeckt ab (oder TOKEN_PIN); dieses Skript liest, speichert und wiederholt sie nicht.
//
// Einzeln aufrufbar: npm run release:sign

import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const WURZEL = fileURLToPath(new URL('..', import.meta.url))
const MODUL = process.env.SAFENET_MODULE || '/usr/lib/libeToken.so'

/** Pfad von winsign oder `null`. */
function findeWinsign() {
  if (process.env.SVWS_SIGN_SCRIPT) return existsSync(process.env.SVWS_SIGN_SCRIPT) ? process.env.SVWS_SIGN_SCRIPT : null
  const kandidaten = [
    ...(process.env.PATH ?? '').split(path.delimiter).filter(Boolean).map((p) => path.join(p, 'winsign')),
    path.join(homedir(), '.local/bin/winsign'),
    path.join(WURZEL, '../svws-sign-linux/sign-windows-exe.sh'),
  ]
  return kandidaten.find((k) => existsSync(k)) ?? null
}

/**
 * Steckt ein Token? Fragt nur die Steckplätze ab, ohne PIN.
 * @returns {{status: 'token' | 'keiner' | 'unbekannt', text: string}}
 */
export function erkenneToken() {
  if (!existsSync(MODUL)) return { status: 'unbekannt', text: `Der SafeNet-Treiber fehlt (${MODUL}).` }
  const r = spawnSync('pkcs11-tool', ['--module', MODUL, '--list-token-slots'], { encoding: 'utf8', timeout: 20_000 })
  if (r.error) return { status: 'unbekannt', text: `Die Steckplätze lassen sich nicht abfragen (${r.error.code === 'ENOENT' ? 'pkcs11-tool aus dem Paket opensc fehlt' : r.error.message}).` }
  const name = /token label\s*:\s*(.+)/i.exec(r.stdout)
  if (name) return { status: 'token', text: name[1].trim() }
  if (r.status !== 0 && !/no slots/i.test(r.stdout + r.stderr)) return { status: 'unbekannt', text: 'Die Abfrage des Signatur-Tokens ist fehlgeschlagen.' }
  return { status: 'keiner', text: 'Es ist kein Signatur-Token eingesteckt.' }
}

/** Signiert die Datei an Ort und Stelle; bei einem Fehler bleibt sie unverändert und die Funktion wirft. */
export function signiere(datei) {
  const winsign = findeWinsign()
  if (winsign === null) throw new Error('winsign wurde nicht gefunden. Einrichtung: README von svws-sign-linux.')
  const ziel = datei.replace(/\.exe$/i, '.signiert.exe')
  const r = spawnSync(winsign, ['--token', 'safenet', datei, ziel], { stdio: 'inherit' })
  if (r.status !== 0 || !existsSync(ziel)) {
    rmSync(ziel, { force: true })
    throw new Error('Das Signieren ist fehlgeschlagen. Vor einem neuen Versuch die PIN prüfen: Zu viele falsche Eingaben sperren den Token.')
  }
  renameSync(ziel, datei)
}

export const installerPfad = () => {
  const { version } = JSON.parse(readFileSync(path.join(WURZEL, 'package.json'), 'utf8'))
  return path.join(WURZEL, `release/SVWS-Backup-Setup-${version}.exe`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const datei = installerPfad()
  if (!existsSync(datei)) {
    console.error(`✖ ${datei} fehlt. Bitte zuerst \`npm run release:build\` ausführen.`)
    process.exit(1)
  }
  const token = erkenneToken()
  if (token.status !== 'token') {
    console.warn(`\n⚠ ${token.text} Der Windows-Installer bleibt UNSIGNIERT.\n`)
  } else {
    console.log(`\n▶ Token „${token.text}“ erkannt, der Windows-Installer wird signiert.`)
    try {
      signiere(datei)
    } catch (e) {
      console.error(`\n✖ ${e.message}`)
      process.exit(1)
    }
  }
}

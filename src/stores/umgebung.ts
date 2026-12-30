import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { AppInfo, Werkzeuge } from '@/types/bridge';

/** Zustand der Laufumgebung: Läuft die App in Electron, und sind die MariaDB-Programme vorhanden? */
export const useUmgebungStore = defineStore('umgebung', () => {
  const info = ref<AppInfo | null>(null);
  const werkzeuge = ref<Werkzeuge | null>(null);
  const geladen = ref(false);
  /** Steuert den Einstellungsdialog (Zahnrad in der Kopfleiste). */
  const einstellungenOffen = ref(false);

  const inElectron = computed(() => window.svwsBackup !== undefined);
  const dumpVerfuegbar = computed(() => werkzeuge.value?.dump != null);
  const clientVerfuegbar = computed(() => werkzeuge.value?.client != null);

  async function laden(): Promise<void> {
    const bruecke = window.svwsBackup;
    if (bruecke) {
      [info.value, werkzeuge.value] = await Promise.all([bruecke.appInfo(), bruecke.werkzeugeSuchen()]);
    }
    geladen.value = true;
  }

  /** Lässt den Benutzer den Ordner der MariaDB-Programme wählen; gibt eine Fehlermeldung zurück oder `null`. */
  async function verzeichnisWaehlen(): Promise<string | null> {
    const bruecke = window.svwsBackup;
    if (!bruecke) return 'Nur in der Desktop-App verfügbar.';
    const antwort = await bruecke.mariadbVerzeichnisWaehlen();
    if (antwort.ok) werkzeuge.value = antwort.daten;
    return antwort.ok || antwort.abgebrochen ? null : antwort.fehler;
  }

  async function verzeichnisZuruecksetzen(): Promise<string | null> {
    const bruecke = window.svwsBackup;
    if (!bruecke) return 'Nur in der Desktop-App verfügbar.';
    const antwort = await bruecke.mariadbVerzeichnisZuruecksetzen();
    if (antwort.ok) werkzeuge.value = antwort.daten;
    return antwort.ok ? null : antwort.fehler;
  }

  return { verzeichnisWaehlen, verzeichnisZuruecksetzen, info, werkzeuge, geladen, einstellungenOffen, inElectron, dumpVerfuegbar, clientVerfuegbar, laden };
});

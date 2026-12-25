<script setup lang="ts">
import { computed, onMounted } from 'vue';
import Button from 'primevue/button';
import Message from 'primevue/message';
import { useUmgebungStore } from '@/stores/umgebung';
import { useSitzungStore } from '@/stores/sitzung';
import { useSicherungStore } from '@/stores/sicherung';
import { useTheme } from '@/composables/useTheme';
import AnmeldungView from '@/views/AnmeldungView.vue';
import SchemaListeView from '@/views/SchemaListeView.vue';
import EinstellungenDialog from '@/components/EinstellungenDialog.vue';
import RestoreDialog from '@/components/RestoreDialog.vue';
import MehrfachRestoreDialog from '@/components/MehrfachRestoreDialog.vue';
import AnhebenDialog from '@/components/AnhebenDialog.vue';
import EinrichtenDialog from '@/components/EinrichtenDialog.vue';
import SchemaAnlegenDialog from '@/components/SchemaAnlegenDialog.vue';
import SchemaLoeschenDialog from '@/components/SchemaLoeschenDialog.vue';
import SicherungenDialog from '@/components/SicherungenDialog.vue';

const umgebung = useUmgebungStore();
const sitzung = useSitzungStore();
const sicherung = useSicherungStore();
const theme = useTheme();
onMounted(async () => {
  await umgebung.laden();
  // Der Sicherungsordner gilt für die ganze App, auch schon vor der Anmeldung.
  if (umgebung.inElectron) await sicherung.laden();
});

const themeSymbol = computed(() => ({ light: 'pi-sun', dark: 'pi-moon', system: 'pi-desktop' })[theme.mode.value]);
const themeText = computed(
  () => ({ light: 'Hell', dark: 'Dunkel', system: 'Wie das System' })[theme.mode.value],
);
/** Nach der Anmeldung nutzt der Arbeitsbereich die volle Breite; davor steht die Anmeldung mittig. */
const breit = computed(() => umgebung.inElectron && sitzung.angemeldet);
const clientFehlt = computed(() => !umgebung.dumpVerfuegbar || !umgebung.clientVerfuegbar);
</script>

<template>
  <div class="huelle">
    <header class="kopfleiste">
      <div class="marke">
        <i class="pi pi-database marke-symbol" aria-hidden="true" />
        <div>
          <h1 class="marke-name">SVWS Backup</h1>
          <p class="gedaempft">Schemas sichern und wiederherstellen</p>
        </div>
      </div>
      <div class="kopf-rechts">
        <span v-if="umgebung.info" class="version">Version {{ umgebung.info.version }}</span>
        <Button
          v-if="umgebung.inElectron"
          icon="pi pi-cog"
          severity="secondary"
          text
          rounded
          size="large"
          aria-label="Einstellungen"
          v-tooltip.bottom="'Einstellungen'"
          @click="umgebung.einstellungenOffen = true"
        />
        <Button
          :icon="`pi ${themeSymbol}`"
          severity="secondary"
          text
          rounded
          size="large"
          :aria-label="`Erscheinungsbild: ${themeText}`"
          v-tooltip.bottom="`Erscheinungsbild: ${themeText}`"
          @click="theme.wechseln()"
        />
      </div>
    </header>

    <main class="inhalt" :class="breit ? 'inhalt--breit' : 'inhalt--zentriert'">
      <div class="stapel">
        <p v-if="!umgebung.geladen" class="gedaempft">Wird geladen …</p>

        <Message v-else-if="!umgebung.inElectron" severity="error" :closable="false">
          Diese Anwendung läuft nur als Desktop-App (Electron). Im Browser stehen keine Datenbankfunktionen zur
          Verfügung.
        </Message>

        <template v-else>
          <Message v-if="clientFehlt" severity="warn" :closable="false">
            MariaDB-Client nicht vollständig gefunden (mariadb-dump: {{ umgebung.dumpVerfuegbar ? 'ja' : 'nein' }},
            mariadb: {{ umgebung.clientVerfuegbar ? 'ja' : 'nein' }}). Sicherung und Wiederherstellung brauchen beide
            Programme im PATH.
          </Message>

          <SchemaListeView v-if="sitzung.angemeldet" />
          <AnmeldungView v-else />
        </template>
      </div>
    </main>

    <EinstellungenDialog v-if="umgebung.inElectron" />
    <RestoreDialog v-if="umgebung.inElectron" />
    <MehrfachRestoreDialog v-if="umgebung.inElectron" />
    <SicherungenDialog v-if="umgebung.inElectron" />
    <AnhebenDialog v-if="umgebung.inElectron" />
    <EinrichtenDialog v-if="umgebung.inElectron" />
    <SchemaAnlegenDialog v-if="umgebung.inElectron" />
    <SchemaLoeschenDialog v-if="umgebung.inElectron" />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import Button from 'primevue/button';
import Checkbox from 'primevue/checkbox';
import Dialog from 'primevue/dialog';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import ProgressBar from 'primevue/progressbar';
import { useSchemaverwaltungStore } from '@/stores/schemaverwaltung';
import { useSicherungenStore, zeitpunktVon } from '@/stores/sicherungen';
import { useSitzungStore } from '@/stores/sitzung';
import { formatBytes, formatDatumZeit } from '@/utils/format';
import { sicherungenVon } from '@/utils/schemaUebersicht';

/** Schema löschen, die Sicherungen bleiben (ADR 0013). */
const verwaltung = useSchemaverwaltungStore();
const sicherungen = useSicherungenStore();
const sitzung = useSitzungStore();

const eintrag = computed(() => sitzung.schemata.find((s) => s.name === verwaltung.zuLoeschen) ?? null);
const fremd = computed(() => sitzung.svwsStatus === 'ok' && verwaltung.zuLoeschen !== null && sitzung.svwsInfo(verwaltung.zuLoeschen) === null);
const vorhandene = computed(() => {
  if (!sicherungen.geladen || sicherungen.fehler !== null || verwaltung.zuLoeschen === null) return null;
  const datenbank = sitzung.verbindung ? `${sitzung.verbindung.host}:${sitzung.verbindung.port}` : null;
  return sicherungenVon(sicherungen.liste, verwaltung.zuLoeschen, datenbank);
});
const sicherungsText = computed(() => {
  const liste = vorhandene.value;
  if (liste === null) return 'Welche Sicherungen es gibt, ist nicht bekannt.';
  if (liste.length === 0) return 'Bisher gibt es keine Sicherung dieses Schemas.';
  const letzte = formatDatumZeit(Math.max(...liste.map(zeitpunktVon)));
  return liste.length === 1 ? `Die vorhandene Sicherung vom ${letzte} bleibt erhalten.` : `Alle ${liste.length} vorhandenen Sicherungen bleiben erhalten, die letzte ist vom ${letzte}.`;
});
const sichert = computed(() => verwaltung.laeuft && verwaltung.fortschritt?.phase === 'sichern');
</script>

<template>
  <Dialog
    :visible="verwaltung.offen === 'loeschen'"
    modal
    header="Schema löschen"
    :closable="!verwaltung.laeuft"
    :close-on-escape="!verwaltung.laeuft"
    :style="{ width: '40rem' }"
    @update:visible="(v: boolean) => !v && verwaltung.schliessen()"
  >
    <form id="loeschen-formular" class="restore" autocomplete="off" @submit.prevent="verwaltung.loeschen()">
      <Message severity="warn" :closable="false">
        „<strong>{{ verwaltung.zuLoeschen }}</strong>“ wird mit allen Daten aus der Datenbank gelöscht<template v-if="eintrag">
          ({{ eintrag.tabellen }} Tabellen, {{ formatBytes(eintrag.bytes) }})</template>. Zurück kommt es nur über eine Sicherung.
        <template v-if="fremd"><br /><strong>Laut SVWS-Server ist das kein SVWS-Schema.</strong></template>
      </Message>
      <p>{{ sicherungsText }}</p>
      <div class="haken">
        <Checkbox v-model="verwaltung.vorherSichern" input-id="loeschen-sichern" binary :disabled="verwaltung.laeuft" />
        <label for="loeschen-sichern">Vorher eine Sicherung des aktuellen Stands anlegen (empfohlen)</label>
      </div>
      <p v-if="verwaltung.sicherungFehlt" class="kachel-hinweis">
        <i class="pi pi-exclamation-triangle" aria-hidden="true" />{{ verwaltung.sicherungFehlt }}
      </p>
      <Message v-if="!verwaltung.vorherSichern && vorhandene?.length === 0" severity="error" :closable="false">
        Ohne Sicherung sind die Daten endgültig verloren.
      </Message>
      <div class="feld">
        <label for="loeschen-bestaetigung">Zur Bestätigung den Namen des Schemas eingeben</label>
        <InputText
          id="loeschen-bestaetigung"
          v-model="verwaltung.bestaetigung"
          spellcheck="false"
          autocomplete="off"
          :invalid="verwaltung.bestaetigung !== '' && verwaltung.bestaetigung !== verwaltung.zuLoeschen"
          :disabled="verwaltung.laeuft"
          fluid
        />
      </div>
      <div v-if="verwaltung.laeuft" role="status">
        <p>{{ sichert ? `Sicherung wird angelegt … ${formatBytes(verwaltung.fortschritt?.bytesGelesen ?? 0)}` : 'Schema wird gelöscht …' }}</p>
        <ProgressBar mode="indeterminate" style="height: 0.4rem" />
      </div>
      <Message v-if="verwaltung.fehler" severity="error" :closable="false" role="alert">{{ verwaltung.fehler }}</Message>
    </form>
    <template #footer>
      <Button v-if="sichert" label="Abbrechen" severity="secondary" text @click="verwaltung.abbrechen()" />
      <Button v-else label="Nicht löschen" severity="secondary" text :disabled="verwaltung.laeuft" @click="verwaltung.schliessen()" />
      <Button
        type="submit"
        form="loeschen-formular"
        label="Endgültig löschen"
        icon="pi pi-trash"
        severity="danger"
        :loading="verwaltung.laeuft"
        :disabled="!verwaltung.loeschbar"
      />
    </template>
  </Dialog>
</template>

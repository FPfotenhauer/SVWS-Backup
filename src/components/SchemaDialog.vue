<script setup lang="ts">
import Button from 'primevue/button';
import Dialog from 'primevue/dialog';
import Tag from 'primevue/tag';
import { zeitpunktVon } from '@/stores/sicherungen';
import { useSitzungStore } from '@/stores/sitzung';
import { formatBytes, formatDatumZeit, formatFormat } from '@/utils/format';
import type { SchemaDetails } from '@/utils/schemaUebersicht';

/** Ausführliche Metadaten der ausgewählten Schemas. */
defineProps<{ details: SchemaDetails[] }>();
const offen = defineModel<boolean>('offen', { required: true });
const sitzung = useSitzungStore();

/** Ohne Antwort des SVWS-Servers ist offen, ob es ein SVWS-Schema ist. */
function svwsText(d: SchemaDetails): string {
  if (d.svws) return d.svws.inKonfiguration ? 'ja, am Server eingerichtet' : 'ja, am Server nicht eingerichtet';
  return sitzung.svwsStatus === 'ok' ? 'nein' : 'nicht bekannt';
}
</script>

<template>
  <Dialog
    v-model:visible="offen"
    modal
    :header="details.length === 1 ? `Schema „${details[0].eintrag.name}“` : `${details.length} ausgewählte Schemas`"
    :style="{ width: '56rem' }"
    :breakpoints="{ '960px': '94vw' }"
  >
    <div class="restore">
      <section v-for="d in details" :key="d.eintrag.name" class="einstellung schema-details">
        <h3 v-if="details.length > 1 || d.svws?.verdorben || d.svws?.deaktiviert">
          {{ d.eintrag.name }}
          <Tag v-if="d.svws?.verdorben" value="verdorben" severity="danger" />
          <Tag v-if="d.svws?.deaktiviert" value="deaktiviert" severity="warn" />
        </h3>
        <div class="schema-spalten">
          <dl class="werkzeuge">
            <dt>Revision</dt>
            <dd>{{ d.svws?.revision ?? 'nicht bekannt' }}</dd>
            <dt>SVWS-Schema</dt>
            <dd>{{ svwsText(d) }}</dd>
            <dt>Tabellen</dt>
            <dd>{{ d.eintrag.tabellen }}</dd>
            <dt>Größe</dt>
            <dd>{{ formatBytes(d.eintrag.bytes) }}</dd>
            <dt>Sortierung</dt>
            <dd>{{ d.eintrag.kollation ?? 'nicht bekannt' }}</dd>
            <dt>Letzte Änderung</dt>
            <dd>{{ d.eintrag.geaendert ? formatDatumZeit(d.eintrag.geaendert) : 'nicht bekannt' }}</dd>
          </dl>
          <dl class="werkzeuge">
            <dt>Sicherungen</dt>
            <dd v-if="d.sicherungen === null">nicht bekannt</dd>
            <dd v-else-if="d.sicherungen.length === 0">noch keine</dd>
            <template v-else>
              <dd>{{ d.sicherungen.length }}</dd>
              <dt>Letzte Sicherung</dt>
              <dd>{{ formatDatumZeit(zeitpunktVon(d.sicherungen[0])) }}</dd>
              <dt>Format</dt>
              <dd>{{ formatFormat(d.sicherungen[0].format) }}, {{ formatBytes(d.sicherungen[0].bytes) }}</dd>
              <dt>Revision darin</dt>
              <dd>{{ d.sicherungen[0].meta?.revision ?? 'nicht bekannt' }}</dd>
              <dt>Benutzer</dt>
              <dd>{{ d.sicherungen[0].meta?.benutzer ?? 'nicht bekannt' }}</dd>
              <dt>Datei</dt>
              <dd class="auswaehlbar">{{ d.sicherungen[0].name }}</dd>
            </template>
          </dl>
        </div>
      </section>
    </div>
    <template #footer>
      <Button label="Schließen" icon="pi pi-check" @click="offen = false" />
    </template>
  </Dialog>
</template>

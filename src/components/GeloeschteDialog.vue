<script setup lang="ts">
import { computed } from 'vue';
import Button from 'primevue/button';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import Dialog from 'primevue/dialog';
import Message from 'primevue/message';
import { useRestoreStore } from '@/stores/restore';
import { useSicherungenStore, zeitpunktVon } from '@/stores/sicherungen';
import { useSitzungStore } from '@/stores/sitzung';
import { formatDatumZeit, formatFormat } from '@/utils/format';
import type { GeloeschtesSchema } from '@/utils/schemaUebersicht';

/** Schemas, von denen es Sicherungen gibt, die aber nicht mehr in der Datenbank stehen. */
defineProps<{ schemas: GeloeschtesSchema[] }>();
const offen = defineModel<boolean>('offen', { required: true });

const restore = useRestoreStore();
const sicherungen = useSicherungenStore();
const sitzung = useSitzungStore();
const datenbank = computed(() => (sitzung.verbindung ? `${sitzung.verbindung.host}:${sitzung.verbindung.port}` : null));

function wiederherstellen(schema: GeloeschtesSchema): void {
  offen.value = false;
  void restore.oeffnenGeloeschtes(
    sitzung.schemata.map((s) => s.name),
    schema,
  );
}
</script>

<template>
  <Dialog v-model:visible="offen" modal header="Gelöschtes Schema wiederherstellen" :style="{ width: '60rem' }" :breakpoints="{ '960px': '94vw' }">
    <div class="restore">
      <p class="gedaempft">
        Für diese Schemas gibt es Sicherungen, in der Datenbank sind sie nicht mehr vorhanden. Sie werden unter ihrem
        ursprünglichen Namen neu angelegt; die Sicherung lässt sich im nächsten Schritt noch wechseln.
      </p>
      <Message v-if="sicherungen.fehler" severity="error" :closable="false" role="alert">{{ sicherungen.fehler }}</Message>
      <DataTable :value="schemas" data-key="name" size="small" scrollable scroll-height="24rem">
        <template #empty>Zu allen gesicherten Schemas gibt es auch ein Schema in der Datenbank.</template>
        <Column header="Schema">
          <template #body="{ data }">
            <strong>{{ data.name }}</strong>
            <div v-if="data.letzte.meta?.datenbank && data.letzte.meta.datenbank !== datenbank" class="gedaempft">
              gesichert auf {{ data.letzte.meta.datenbank }}
            </div>
          </template>
        </Column>
        <Column header="Letzte Sicherung">
          <template #body="{ data }">{{ formatDatumZeit(zeitpunktVon(data.letzte)) }}</template>
        </Column>
        <Column header="Revision" body-class="zahl" header-class="zahl">
          <template #body="{ data }">{{ data.letzte.meta?.revision ?? '–' }}</template>
        </Column>
        <Column header="Format">
          <template #body="{ data }">{{ formatFormat(data.letzte.format) }}</template>
        </Column>
        <Column header="Sicherungen" body-class="zahl" header-class="zahl">
          <template #body="{ data }">{{ data.anzahl }}</template>
        </Column>
        <Column header="" body-style="text-align: right">
          <template #body="{ data }">
            <Button label="Wiederherstellen …" size="small" @click="wiederherstellen(data)" />
          </template>
        </Column>
      </DataTable>
    </div>
    <template #footer>
      <Button label="Schließen" severity="secondary" text @click="offen = false" />
    </template>
  </Dialog>
</template>
